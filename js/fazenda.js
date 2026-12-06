// ===== Alimentação na fazenda (fazenda.html) =====
// Os nomes chegam do RSVP na URL (?n=Nome&n=Nome). Cada convidado escolhe os dias;
// "Confirmar dias" grava na planilha pelo Apps Script e só então aparece o Pix.
// Quem já registrou fica travado (para mudar, fala com os noivos).
// Sem nomes na URL: só calcula pela quantidade de pessoas, sem registrar.

// mesmos valores do js/main.js (este arquivo roda sozinho na fazenda.html)
const RSVP_URL   = 'https://script.google.com/macros/s/AKfycbxqi6StnXehf2qvmKgNCXJ1zPC74REGD5XH_H0EoiVQH4pPqcAR_ereT1AL1ObSFFc/exec';
const RSVP_CHAVE = '6u96XvGyPwSW2unH6bNjbMx2u9eH';

// preços também no apps-script/rsvp.gs (o valor gravado é calculado lá)
const DIAS = [
  { id: 'sex', curto: 'Sex', nome: 'Sexta',   prato: 'Massas',                             preco: 58 },
  { id: 'sab', curto: 'Sáb', nome: 'Sábado',  prato: 'Café da manhã + Almoço tradicional', preco: 116 },
  { id: 'dom', curto: 'Dom', nome: 'Domingo', prato: 'Café da manhã + Churrasco',          preco: 116 },
];

const PIX = { chave: 'flavionieland1@gmail.com', nome: 'Flavio Nieland da Silva', cidade: 'SAO PAULO' };

const nomesUrl = new URLSearchParams(location.search).getAll('n').map((n) => n.trim()).filter(Boolean).slice(0, 20);
const semNomes = !nomesUrl.length;

// cada convidado: { nome, rotulo, dias: Set, registrado, valor }
let grupo = [];
let qtd = 1;
let pagoAgora = null;    // valor registrado nesta visita (Pix logo depois de confirmar)

const elSelecao = document.getElementById('aliSelecao');
const elFim = document.getElementById('aliFim');

/* ---------- contas ---------- */
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const subtotal = (c) => DIAS.reduce((s, d) => s + (c.dias.has(d.id) ? d.preco : 0), 0);
const pendentes = () => grupo.filter((c) => !c.registrado);
const valorDe = (c) => (c.registrado ? c.valor : subtotal(c));
const textoDias = (c) => (c.dias.size ? DIAS.filter((d) => c.dias.has(d.id)).map((d) => d.curto).join(', ') : 'nenhum dia');
const todosOsDias = () => new Set(DIAS.map((d) => d.id));

/* ---------- Pix com valor (BR Code estático com o campo 54) ---------- */
function campo(id, valor) { return id + String(valor.length).padStart(2, '0') + valor; }

function crc16(s) {
  let c = 0xFFFF;
  for (const b of new TextEncoder().encode(s)) {
    c ^= b << 8;
    for (let i = 0; i < 8; i++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF;
  }
  return c.toString(16).toUpperCase().padStart(4, '0');
}

function payloadPix(valor) {
  const conta = campo('00', 'BR.GOV.BCB.PIX') + campo('01', PIX.chave);
  const p = campo('00', '01') + campo('26', conta) + campo('52', '0000') + campo('53', '986')
    + campo('54', valor.toFixed(2)) + campo('58', 'BR') + campo('59', PIX.nome) + campo('60', PIX.cidade)
    + campo('62', campo('05', '***')) + '6304';
  return p + crc16(p);
}

function qrSvg(texto) {
  const qr = qrcode(0, 'M');
  qr.addData(texto);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

/* ---------- render ---------- */
function renderDias() {
  document.getElementById('aliDias').innerHTML = DIAS.map((d) => `
    <div class="ali-dia">
      <div class="ali-dia__nome">${d.nome}</div>
      <div class="ali-dia__prato">${d.prato}</div>
      <div class="ali-dia__preco">${brl(d.preco)} por pessoa</div>
    </div>`).join('');
}

function cartao(c, i) {
  if (c.registrado) {
    return `
      <div class="ali-cartao ali-cartao--trava">
        <div class="ali-cartao__topo"><span class="ali-cartao__nome">${escapa(c.rotulo)}</span><span class="ali-trava">Registrado</span></div>
        <div class="ali-cartao__dias">${textoDias(c)} · ${brl(c.valor)}</div>
      </div>`;
  }
  return `
    <div class="ali-cartao">
      <div class="ali-cartao__topo"><span class="ali-cartao__nome">${escapa(c.rotulo)}</span><span class="ali-cartao__sub">${brl(subtotal(c))}</span></div>
      <div class="ali-lista" role="group" aria-label="Dias de ${escapa(c.rotulo)}">${DIAS.map((d) => `
        <button type="button" role="checkbox" class="ali-item" data-c="${i}" data-d="${d.id}" aria-checked="${c.dias.has(d.id)}">
          <span class="ali-item__caixa" aria-hidden="true">✓</span>
          <span class="ali-item__txt"><b>${d.nome}</b><small>${d.prato}</small></span>
          <span class="ali-item__preco">${c.dias.has(d.id) ? '' : '+ '}${brl(d.preco)}</span>
        </button>`).join('')}
      </div>
    </div>`;
}

function contaPorPessoa(lista) {
  return `<ul class="ali-conta">${lista.map((c) => `
    <li><span>${escapa(c.rotulo)} <small>${textoDias(c)}</small></span><span>${brl(valorDe(c))}</span></li>`).join('')}</ul>`;
}

function blocoPix(valor, titulo) {
  const p = payloadPix(valor);
  return `
    <div class="ali-pix">
      <h3>${titulo}</h3>
      <p class="ali-pix__valor">${brl(valor)}</p>
      <div class="ali-pix__qr" aria-label="QR Code do Pix">${qrSvg(p)}</div>
      <button type="button" class="ali-copiar" data-copiar="${escapa(p)}">
        <span><span class="ali-copiar__rot">Pix copia e cola</span><span class="ali-copiar__txt">${escapa(p)}</span></span>
        <span aria-hidden="true">⧉</span>
      </button>
      <p class="ali-copiado" id="aliCopiado" aria-live="polite"></p>
      <p class="ali-nota">O valor já vem preenchido no app do banco. Recebedor: ${PIX.nome}.</p>
    </div>`;
}

function renderFim() {
  if (semNomes) {
    const t = grupo.reduce((s, c) => s + subtotal(c), 0);
    elFim.innerHTML = `
      <div class="ali-total">
        <div class="ali-total__linha"><span class="ali-total__rot">Total a pagar</span><span class="ali-total__valor">${brl(t)}</span></div>
        ${contaPorPessoa(grupo)}
        <p class="ali-total__det">Depois do Pix, mande o comprovante para os noivos com o nome de cada pessoa.</p>
      </div>
      ${t > 0 ? blocoPix(t, 'Pague pelo Pix') : ''}`;
    return;
  }

  const abertos = pendentes();
  if (abertos.length) {
    const t = abertos.reduce((s, c) => s + subtotal(c), 0);
    elFim.innerHTML = `
      <div class="ali-total">
        <div class="ali-total__linha"><span class="ali-total__rot">Total a pagar</span><span class="ali-total__valor">${brl(t)}</span></div>
        ${contaPorPessoa(abertos)}
        ${abertos.length < grupo.length ? '<p class="ali-total__det">Quem já registrou não entra de novo nesta conta.</p>' : ''}
        <button type="button" class="ali-btn" id="aliConfirmar">Confirmar dias</button>
        <p class="ali-erro" id="aliErro" aria-live="polite"></p>
      </div>`;
    return;
  }

  // todo mundo registrado: resumo travado + Pix (logo depois de confirmar, ou para quem voltou sem ter pago)
  const total = grupo.reduce((s, c) => s + c.valor, 0);
  const valorPix = pagoAgora !== null ? pagoAgora : total;
  elFim.innerHTML = `
    <div class="ali-pix ali-pix--resumo">
      <h3>Dias registrados</h3>
      <ul class="ali-resumo">${grupo.map((c) => `<li><span>${escapa(c.rotulo)}</span><span>${textoDias(c)} · ${brl(c.valor)}</span></li>`).join('')}</ul>
      <p class="ali-nota">Para mudar algum dia, fale com os noivos.</p>
    </div>
    ${valorPix > 0
      ? blocoPix(valorPix, pagoAgora !== null ? 'Pague pelo Pix' : 'Se ainda não fez o Pix')
      : '<div class="ali-total"><div class="ali-total__linha"><span class="ali-total__rot">Total</span><span class="ali-total__valor">Nada a pagar</span></div></div>'}`;
}

function render() {
  const topo = semNomes ? `
    <p class="ali-nota">Quantas pessoas do seu grupo?</p>
    <div class="ali-qtd">
      <button type="button" data-qtd="-1" aria-label="Menos uma pessoa">−</button><b>${qtd}</b><button type="button" data-qtd="1" aria-label="Mais uma pessoa">+</button>
    </div>` : '';
  const dica = pendentes().length ? '<p class="ali-dica">Marque os dias em que cada pessoa vai comer com a gente</p>' : '';
  elSelecao.innerHTML = topo + dica + grupo.map(cartao).join('');
  renderFim();
}

/* ---------- carga ---------- */
function montaSemNomes() {
  const antes = grupo;
  grupo = Array.from({ length: qtd }, (_, i) => antes[i] || { nome: '', rotulo: 'Pessoa ' + (i + 1), dias: todosOsDias(), registrado: false, valor: 0 });
}

function aplicaRegistro(c, reg) {
  c.registrado = true;
  c.dias = new Set(reg.dias || []);
  c.valor = Number(reg.valor) || 0;
}

async function carregar() {
  renderDias();
  if (semNomes) { montaSemNomes(); render(); return; }

  grupo = nomesUrl.map((n) => ({ nome: n, rotulo: maiusculas(n), dias: todosOsDias(), registrado: false, valor: 0 }));
  try {
    const dados = await (await fetch(RSVP_URL)).json();
    const porChave = {};
    (dados.convidados || []).forEach((c) => { porChave[normaliza(c.nome)] = c; });
    grupo.forEach((c) => {
      const achado = porChave[normaliza(c.nome)];
      if (achado && achado.alimentacao) aplicaRegistro(c, achado.alimentacao);
    });
  } catch (e) {
    // sem a lista, segue com todos abertos; o registro confere de novo no servidor
  }
  render();
}

/* ---------- interação ---------- */
async function confirmar(botao) {
  const erro = document.getElementById('aliErro');
  const abertos = pendentes();
  botao.disabled = true;
  botao.textContent = 'Registrando…';
  erro.textContent = '';

  try {
    // text/plain de propósito: sem preflight de CORS (ver js/main.js)
    const resposta = await fetch(RSVP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        chave: RSVP_CHAVE,
        acao: 'alimentacao',
        registros: abertos.map((c) => ({ nome: c.nome, dias: [...c.dias] })),
      }),
    });
    const dados = await resposta.json();
    if (!dados.ok || !Array.isArray(dados.registros)) throw new Error(dados.erro || 'falhou');

    let novo = 0;
    dados.registros.forEach((reg) => {
      const c = grupo.find((g) => normaliza(g.nome) === normaliza(reg.nome));
      if (!c) return;
      if (abertos.includes(c) && reg.novo) novo += Number(reg.valor) || 0;
      aplicaRegistro(c, reg);
    });
    pagoAgora = novo;
    render();
    elFim.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    erro.textContent = 'Não consegui registrar agora. Toque em confirmar de novo ou fale com os noivos.';
    botao.disabled = false;
    botao.textContent = 'Confirmar dias';
  }
}

async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
  } catch (e) {
    const area = document.createElement('textarea');
    area.value = texto;
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  const msg = document.getElementById('aliCopiado');
  msg.textContent = 'Copiado!';
  setTimeout(() => { msg.textContent = ''; }, 2000);
}

document.getElementById('alimentacao').addEventListener('click', (e) => {
  const bt = e.target.closest('[data-c][data-d]');
  if (bt) {
    const c = grupo[Number(bt.dataset.c)];
    if (c.dias.has(bt.dataset.d)) c.dias.delete(bt.dataset.d); else c.dias.add(bt.dataset.d);
    render();
    elSelecao.querySelector(`[data-c="${bt.dataset.c}"][data-d="${bt.dataset.d}"]`)?.focus({ preventScroll: true });
    return;
  }
  const mais = e.target.closest('[data-qtd]');
  if (mais) {
    qtd = Math.max(1, Math.min(20, qtd + Number(mais.dataset.qtd)));
    montaSemNomes();
    render();
    return;
  }
  if (e.target.closest('#aliConfirmar')) { confirmar(e.target.closest('#aliConfirmar')); return; }
  const cop = e.target.closest('[data-copiar]');
  if (cop) copiar(cop.dataset.copiar);
});

/* ---------- nomes (mesmas regras do js/main.js) ---------- */
function normaliza(s) {
  return String(s).replace(/\s+/g, ' ').trim()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

function maiusculas(s) {
  const miudas = ['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'du'];
  return s.toLowerCase().split(' ').map((p, i) =>
    (i > 0 && miudas.includes(p)) ? p : p.charAt(0).toUpperCase() + p.slice(1)
  ).join(' ');
}

function escapa(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

carregar();
