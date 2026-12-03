/**
 * RSVP do site do casamento — Miriã & Flávio
 * Script preso à planilha "casamento". Publicado como App da Web (doGet + doPost).
 *
 * Publicar uma mudança: Implantar → Gerenciar implantações → lápis →
 * Versão: "Nova versão" → Implantar. Só salvar não publica, e "Nova implantação"
 * gera outra URL (o site continuaria apontando pra versão velha).
 *
 * Regras (grill de 20/10/2026):
 *  - GET  devolve a lista da aba "Convidados Site": nome (coluna A) + fazenda (coluna D)
 *  - POST recebe { chave, nomes: [..], isca } e só aceita nomes IDÊNTICOS aos da
 *    coluna A (ignorando acento, maiúscula e espaço duplo). Nome desconhecido rejeita
 *    o pedido inteiro; nada vai pra aba de fallback.
 *  - marca cada linha casada: B = true, C = data/hora de Brasília (reconfirmação sobrescreve)
 *  - responde fazenda = true só se TODOS os nomes confirmados têm D = TRUE
 *
 * Alimentação na fazenda (grill de 03/12/2026):
 *  - GET também devolve, por nome, o que já foi registrado: alimentacao = { dias: [..], valor } ou null
 *  - POST { chave, acao: 'alimentacao', registros: [{ nome, dias: ['sex','sab','dom'] }] }
 *    grava os dias e o valor (calculado AQUI) nas colunas "Dias alimentação" e
 *    "Valor alimentação", achadas pelo cabeçalho (criadas no fim se não existirem).
 *    Só para quem tem D = TRUE. Quem já registrou não é sobrescrito (trava por pessoa).
 */

const ABA_LISTA = 'Convidados Site';
const CHAVE     = '6u96XvGyPwSW2unH6bNjbMx2u9eH';   // tem que bater com a do js/main.js
const FUSO      = 'America/Sao_Paulo';
const MAX_NOMES = 20;

const COL_DIAS  = 'Dias alimentação';
const COL_VALOR = 'Valor alimentação';
const REFEICOES = [                                  // mesmos preços do js/fazenda.js
  { id: 'sex', rotulo: 'Sex', preco: 58 },
  { id: 'sab', rotulo: 'Sáb', preco: 116 },
  { id: 'dom', rotulo: 'Dom', preco: 116 },
];
const NENHUM_DIA = 'nenhum dia';

/* ============================================================
   Entrada
   ============================================================ */

function doGet() {
  const convidados = lerLista().map(function (c) {
    return { nome: c.nome, fazenda: c.fazenda, alimentacao: c.alimentacao };
  });
  return responde({ ok: true, convidados: convidados });
}

function doPost(e) {
  try {
    const corpo = JSON.parse(e.postData.contents);

    // chave fixa: barra robô que achou a URL varrendo, não quem lê o JS
    if (corpo.chave !== CHAVE) return responde({ ok: false, erro: 'chave' });

    // campo isca: humano nunca preenche, robô de spam sim
    if (corpo.isca) return responde({ ok: true, fazenda: false });

    if (corpo.acao === 'alimentacao') {
      const registros = Array.isArray(corpo.registros) ? corpo.registros : [];
      if (!registros.length || registros.length > MAX_NOMES) return responde({ ok: false, erro: 'nomes' });
      return responde(registraAlimentacao(registros));
    }

    const nomes = Array.isArray(corpo.nomes) ? corpo.nomes.map(function (n) { return String(n || ''); }) : [];
    if (!nomes.length || nomes.length > MAX_NOMES) return responde({ ok: false, erro: 'nomes' });

    return responde(registra(nomes));

  } catch (err) {
    console.error(err);
    return responde({ ok: false, erro: 'interno' });
  }
}

function responde(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ============================================================
   Planilha
   ============================================================ */

/** [{ linha, nome, fazenda, alimentacao }] da aba, pulando o cabeçalho e as linhas vazias */
function lerLista() {
  const lista = SpreadsheetApp.getActive().getSheetByName(ABA_LISTA);
  if (!lista) throw new Error('aba "' + ABA_LISTA + '" não encontrada');

  // a coluna E ("Nomes Miri") desce muito mais que a A — por isso leio a coluna
  // inteira e filtro, em vez de confiar no getLastRow() da aba
  const valores = lista.getRange(1, 1, lista.getMaxRows(), lista.getLastColumn()).getValues();
  const col = colunasAlimentacao(valores[0]);
  const saida = [];
  for (let i = 1; i < valores.length; i++) {          // i=1 pula o cabeçalho
    const nome = limpaEspacos(String(valores[i][0] || ''));
    if (!nome) continue;
    saida.push({
      linha: i + 1,
      nome: nome,
      fazenda: valores[i][3] === true || String(valores[i][3]).toUpperCase() === 'TRUE',
      alimentacao: col.dias ? leAlimentacao(valores[i][col.dias - 1], valores[i][col.valor - 1]) : null,
    });
  }
  return saida;
}

/** { dias, valor } = número (1-based) das colunas de alimentação, ou null se o cabeçalho não existe */
function colunasAlimentacao(cabecalho) {
  const nomes = cabecalho.map(function (h) { return chave(h); });
  const dias = nomes.indexOf(chave(COL_DIAS));
  const valor = nomes.indexOf(chave(COL_VALOR));
  return { dias: dias === -1 ? null : dias + 1, valor: valor === -1 ? null : valor + 1 };
}

/** célula "Sex, Sáb" / "nenhum dia" -> { dias: ['sex','sab'], valor }; vazia -> null */
function leAlimentacao(texto, valor) {
  texto = limpaEspacos(String(texto || ''));
  if (!texto) return null;
  const rotulos = texto === NENHUM_DIA ? [] : texto.split(',').map(function (t) { return chave(t); });
  const dias = REFEICOES.filter(function (r) { return rotulos.indexOf(chave(r.rotulo)) !== -1; }).map(function (r) { return r.id; });
  return { dias: dias, valor: Number(valor) || 0 };
}

function registraAlimentacao(registros) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const lista = lerLista();
    const porChave = {};
    lista.forEach(function (c) { porChave[chave(c.nome)] = c; });

    // valida tudo antes de gravar qualquer linha
    const pedidos = [];
    for (let i = 0; i < registros.length; i++) {
      const r = registros[i] || {};
      const achado = porChave[chave(r.nome)];
      if (!achado) return { ok: false, erro: 'desconhecido', nome: String(r.nome) };
      if (!achado.fazenda) return { ok: false, erro: 'fora-da-fazenda', nome: achado.nome };
      const pedidosDias = Array.isArray(r.dias) ? r.dias.map(String) : [];
      const escolhidas = REFEICOES.filter(function (ref) { return pedidosDias.indexOf(ref.id) !== -1; });
      if (pedidos.some(function (p) { return p.convidado === achado; })) continue;
      pedidos.push({ convidado: achado, refeicoes: escolhidas });
    }

    const aba = SpreadsheetApp.getActive().getSheetByName(ABA_LISTA);
    const col = colunasAlimentacao(aba.getRange(1, 1, 1, aba.getLastColumn()).getValues()[0]);
    if (!col.dias || !col.valor) {
      const fim = aba.getLastColumn();
      if (!col.dias)  { col.dias = fim + 1;  aba.getRange(1, col.dias).setValue(COL_DIAS); }
      if (!col.valor) { col.valor = Math.max(fim, col.dias) + 1; aba.getRange(1, col.valor).setValue(COL_VALOR); }
    }

    const saida = pedidos.map(function (p) {
      const c = p.convidado;
      if (c.alimentacao) {                              // trava: já registrado não muda
        return { nome: c.nome, dias: c.alimentacao.dias, valor: c.alimentacao.valor, novo: false };
      }
      const texto = p.refeicoes.length ? p.refeicoes.map(function (r) { return r.rotulo; }).join(', ') : NENHUM_DIA;
      const valor = p.refeicoes.reduce(function (s, r) { return s + r.preco; }, 0);
      aba.getRange(c.linha, col.dias).setValue(texto);
      aba.getRange(c.linha, col.valor).setValue(valor);
      return { nome: c.nome, dias: p.refeicoes.map(function (r) { return r.id; }), valor: valor, novo: true };
    });

    return { ok: true, registros: saida };

  } finally {
    lock.releaseLock();
  }
}

function registra(nomes) {
  // trava: duas pessoas confirmando ao mesmo tempo não se atropelam
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const lista = lerLista();
    const porChave = {};
    lista.forEach(function (c) { porChave[chave(c.nome)] = c; });

    const alvos = [];
    for (let i = 0; i < nomes.length; i++) {
      const achado = porChave[chave(nomes[i])];
      if (!achado) return { ok: false, erro: 'desconhecido', nome: nomes[i] };
      if (alvos.indexOf(achado) === -1) alvos.push(achado);
    }

    const aba   = SpreadsheetApp.getActive().getSheetByName(ABA_LISTA);
    const agora = Utilities.formatDate(new Date(), FUSO, 'dd/MM/yyyy HH:mm:ss');
    alvos.forEach(function (c) {
      aba.getRange(c.linha, 2).setValue(true);     // B = Confirmado?
      aba.getRange(c.linha, 3).setValue(agora);    // C = Data da confirmação
    });

    const todosNaFazenda = alvos.every(function (c) { return c.fazenda; });
    return { ok: true, fazenda: todosNaFazenda };

  } finally {
    lock.releaseLock();
  }
}

/* ============================================================
   Normalização
   ============================================================ */

function limpaEspacos(s) {
  return s.replace(/\s+/g, ' ').trim();
}

/** "  Flávio  NIELAND da Silva " -> "flavio nieland da silva" */
function chave(s) {
  return limpaEspacos(String(s))
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}
