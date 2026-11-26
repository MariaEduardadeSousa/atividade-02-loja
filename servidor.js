const express = require('express');
const { randomUUID } = require('crypto');

const app = express();

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// O catálogo permanece em memória e os preços ficam em centavos.
const produtos = [
  { id: 1, nome: 'Caderno universitário', preco: 2490 },
  { id: 2, nome: 'Caneta azul', preco: 250 },
  { id: 3, nome: 'Mochila', preco: 14900 },
  { id: 4, nome: 'Garrafa térmica', preco: 5990 },
  { id: 5, nome: 'Fone de ouvido', preco: 8900 },
];

function reais(centavos) {
  return 'R$ ' + (centavos / 100).toFixed(2).replace('.', ',');
}

function buscaProduto(id) {
  return produtos.find((p) => p.id === Number(id));
}

// As sessões e os pedidos ficam na memória do servidor.
const sessoes = new Map();
const pedidos = new Map();
let proximoPedido = 1;

function leCookie(cabecalho, nome) {
  if (!cabecalho) return null;

  const parte = cabecalho.split(';').find(
    (item) => item.trim().startsWith(nome + '=')
  );

  return parte ? parte.trim().slice(nome.length + 1) : null;
}

function enviaCookie(resposta, sid) {
  const validade = new Date(Date.now() + 2 * 60 * 60 * 1000).toUTCString();

  resposta.setHeader(
    'Set-Cookie',
    `sid=${sid}; Max-Age=7200; Expires=${validade}; Path=/; HttpOnly; SameSite=Lax`
  );
}

function apagaCookie(resposta) {
  resposta.setHeader(
    'Set-Cookie',
    'sid=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; HttpOnly; SameSite=Lax'
  );
}

// Middleware: encontra ou cria a sessão antes das rotas.
app.use((requisicao, resposta, proximo) => {
  let sid = leCookie(requisicao.headers.cookie, 'sid');
  let sessao = sid ? sessoes.get(sid) : null;

  if (!sessao) {
    sid = randomUUID();
    sessao = { nome: null, carrinho: new Map() };
    sessoes.set(sid, sessao);
    enviaCookie(resposta, sid);
  }

  requisicao.sid = sid;
  requisicao.sessao = sessao;

  proximo();
});

function escapa(texto) {
  return String(texto).replace(/[&<>"']/g, (caractere) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[caractere]);
}

// Página principal.
function montaPagina(requisicao, resposta, mensagem = '', status = 200) {
  const sessao = requisicao.sessao;

  const vitrine = produtos.map((p) => `
    <li>
      <span>${escapa(p.nome)}</span>
      <strong>${reais(p.preco)}</strong>
      <form method="POST" action="/carrinho/${p.id}">
        <button type="submit">Adicionar</button>
      </form>
    </li>`).join('');

  let itensCarrinho = '';
  let total = 0;

  for (const [id, quantidade] of sessao.carrinho) {
    const produto = buscaProduto(id);

    if (!produto) continue;

    const subtotal = produto.preco * quantidade;
    total += subtotal;

    itensCarrinho += `
      <li>
        <span>${quantidade} x ${escapa(produto.nome)}</span>
        <strong>${reais(subtotal)}</strong>
      </li>`;
  }

  if (!itensCarrinho) {
    itensCarrinho = '<p class="vazio">Seu carrinho está vazio.</p>';
  }

  const identificacao = sessao.nome
    ? `<div class="saudacao">
         <span>Olá, ${escapa(sessao.nome)}!</span>
         <form method="POST" action="/sair">
           <button type="submit">Sair</button>
         </form>
       </div>`
    : `<form method="POST" action="/entrar">
         <label>Seu nome:
           <input name="nome" type="text" required>
         </label>
         <button type="submit">Entrar</button>
       </form>`;

  const meusPedidos = [...pedidos.values()]
    .filter((pedido) => pedido.nome === sessao.nome)
    .map((pedido) => `
      <li>
        <span>Pedido ${pedido.id}</span>
        <strong>${reais(pedido.total)}</strong>
      </li>`)
    .join('');

  const listaPedidos = sessao.nome
    ? `<h2>Seus pedidos</h2>
       ${meusPedidos
         ? `<ul>${meusPedidos}</ul>`
         : '<p class="vazio">Você ainda não fez pedidos.</p>'}`
    : '';

  return resposta.status(status).send(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Loja da Turma</title>
  <link rel="stylesheet" href="/estilo.css">
</head>
<body>
  <header>
    <h1>Loja da Turma</h1>
    <p>Programação WEB I — Atividade 02</p>
  </header>

  ${identificacao}

  ${mensagem ? `<p class="erro">${escapa(mensagem)}</p>` : ''}

  <main>
    <section>
      <h2>Produtos</h2>
      <ul class="vitrine">
        ${vitrine}
      </ul>
    </section>

    <aside>
      <h2>Carrinho</h2>
      <ul>${itensCarrinho}</ul>

      <p class="total">Total: ${reais(total)}</p>

      <form method="POST" action="/pedidos">
        <button type="submit">Fechar pedido</button>
      </form>

      ${listaPedidos}
    </aside>
  </main>
</body>
</html>`);
}

// Entrar.
app.post('/entrar', (requisicao, resposta) => {
  const nome = typeof requisicao.body.nome === 'string'
    ? requisicao.body.nome.trim()
    : '';

  if (!nome) {
    return montaPagina(
      requisicao,
      resposta,
      'Digite seu nome para entrar.',
      400
    );
  }

  requisicao.sessao.nome = nome;
  resposta.redirect(303, '/');
});

// Sair.
app.post('/sair', (requisicao, resposta) => {
  sessoes.delete(requisicao.sid);
  apagaCookie(resposta);
  resposta.redirect(303, '/');
});

// Adicionar produto ao carrinho pela página.
app.post('/carrinho/:id', (requisicao, resposta) => {
  const produto = buscaProduto(requisicao.params.id);

  if (!produto) {
    return resposta.status(404).send('Produto não encontrado.');
  }

  const atual = requisicao.sessao.carrinho.get(produto.id) || 0;

  requisicao.sessao.carrinho.set(produto.id, atual + 1);

  resposta.redirect(303, '/');
});

// Fechar pedido.
app.post('/pedidos', (requisicao, resposta) => {
  if (!requisicao.sessao.nome) {
    return montaPagina(
      requisicao,
      resposta,
      'Diga o seu nome antes de fechar o pedido.',
      401
    );
  }

  if (requisicao.sessao.carrinho.size === 0) {
    return montaPagina(
      requisicao,
      resposta,
      'O carrinho está vazio.',
      400
    );
  }

  const itens = [];
  let total = 0;

  for (const [id, quantidade] of requisicao.sessao.carrinho) {
    const produto = buscaProduto(id);

    if (!produto) continue;

    const subtotal = produto.preco * quantidade;
    total += subtotal;

    itens.push({
      id: produto.id,
      nome: produto.nome,
      preco: produto.preco,
      quantidade,
      subtotal,
    });
  }

  const pedido = {
    id: proximoPedido++,
    nome: requisicao.sessao.nome,
    itens,
    total,
  };

  pedidos.set(pedido.id, pedido);

  requisicao.sessao.carrinho.clear();

  resposta.redirect(303, '/');
});

// Página principal.
app.get('/', (requisicao, resposta) => {
  montaPagina(requisicao, resposta);
});

// API de leitura do catálogo.
app.get('/api/produtos', (requisicao, resposta) => {
  resposta.json(produtos);
});

app.get('/api/produtos/:id', (requisicao, resposta) => {
  const produto = buscaProduto(requisicao.params.id);

  if (!produto) {
    return resposta.status(404).json({
      erro: `Não existe produto ${requisicao.params.id}.`,
    });
  }

  resposta.json(produto);
});

// API do carrinho.
app.get('/api/carrinho', (requisicao, resposta) => {
  const itens = [];
  let total = 0;

  for (const [id, quantidade] of requisicao.sessao.carrinho) {
    const produto = buscaProduto(id);

    if (!produto) continue;

    const subtotal = produto.preco * quantidade;
    total += subtotal;

    itens.push({
      id: produto.id,
      nome: produto.nome,
      preco: produto.preco,
      quantidade,
      subtotal,
    });
  }

  resposta.json({ itens, total });
});

app.put('/api/carrinho/:id', (requisicao, resposta) => {
  const produto = buscaProduto(requisicao.params.id);

  if (!produto) {
    return resposta.status(404).json({
      erro: `Não existe produto ${requisicao.params.id}.`,
    });
  }

  const quantidade = requisicao.body.quantidade;

  if (!Number.isInteger(quantidade) || quantidade < 1) {
    return resposta.status(400).json({
      erro: 'A quantidade deve ser um inteiro a partir de 1.',
    });
  }

  requisicao.sessao.carrinho.set(produto.id, quantidade);

  resposta.json({ mensagem: 'Carrinho atualizado.' });
});

app.delete('/api/carrinho/:id', (requisicao, resposta) => {
  const id = Number(requisicao.params.id);

  if (!requisicao.sessao.carrinho.has(id)) {
    return resposta.status(404).json({
      erro: 'Esse produto não está no carrinho.',
    });
  }

  requisicao.sessao.carrinho.delete(id);

  resposta.status(204).end();
});

// Pedidos do usuário identificado.
app.get('/api/pedidos', (requisicao, resposta) => {
  if (!requisicao.sessao.nome) {
    return resposta.status(401).json({
      erro: 'Entre antes de consultar seus pedidos.',
    });
  }

  const meusPedidos = [...pedidos.values()].filter(
    (pedido) => pedido.nome === requisicao.sessao.nome
  );

  resposta.json(meusPedidos);
});

// Cancelamento de pedido com autorização.
app.delete('/api/pedidos/:id', (requisicao, resposta) => {
  if (!requisicao.sessao.nome) {
    return resposta.status(401).json({
      erro: 'Você precisa entrar.',
    });
  }

  const pedido = pedidos.get(Number(requisicao.params.id));

  if (!pedido) {
    return resposta.status(404).json({
      erro: 'Pedido não encontrado.',
    });
  }

  if (pedido.nome !== requisicao.sessao.nome) {
    return resposta.status(403).json({
      erro: 'Você não pode cancelar o pedido de outra pessoa.',
    });
  }

  pedidos.delete(pedido.id);

  resposta.status(204).end();
});

// Arquivos estáticos: CSS e outros arquivos da pasta publico.
app.use(express.static('publico'));

app.listen(3000, () => {
  console.log('Servidor no ar em http://localhost:3000');
});