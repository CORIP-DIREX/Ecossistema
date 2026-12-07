/* Extração Dados Redes Sociais - Ecossistema
 * Lê dados/manifest.json e baixa só as partições mensais do período escolhido.
 * Contrato das linhas: manifest.colunas (gerado por src/carga.py).
 * Sem dependências: o XLSX é montado aqui (xlsx.js).
 */
(() => {
  "use strict";

  const POR_PAGINA = 20;
  const COLUNAS = [
    { id: "data", rotulo: "01 - Data", largura: 118, tipo: "data" },
    { id: "rede", rotulo: "02 - Rede", largura: 112 },
    { id: "rede_local", rotulo: "Rede Local Post", largura: 92 },
    { id: "link", rotulo: "Post - Link", largura: 116, tipo: "link" },
    { id: "descricao", rotulo: "Post - Descrição", largura: 116 },
    { id: "prop1", rotulo: "Prop 1 - Ident.", largura: 116 },
    { id: "prop2", rotulo: "Prop 2 - Ident.", largura: 116 },
    { id: "alcance", rotulo: "Mtrc - Alcance", largura: 100, tipo: "num", total: true },
    { id: "interacoes", rotulo: "Mtrc/Calc - Interações", largura: 96, tipo: "num", total: true },
    { id: "repercussao_composta", rotulo: "Repercussão Composta", largura: 100, tipo: "num", total: true },
  ];
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];

  // Regras só do DOWNLOAD (a tela mostra todas as redes):
  //  - só entram as redes de REDES_NO_DOWNLOAD (Bluesky, Kwai, Linkedin, Pinterest ficam de fora);
  //  - Instagram cujo link é de Stories (começa com número, ex.: 18227207125168375 ou 1,79259E+16).
  //    Links https://www.instagram.com/p|reel|tv/... e linhas com data no lugar do link ficam.
  const REDES_NO_DOWNLOAD = new Set(["facebook", "instagram", "rede x", "threads", "tiktok", "youtube"]);
  const LINK_STORIES = /^\d+([.,]\d+)?(e\+?\d+)?$/i;
  const entraNoDownload = (l) => {
    const rede = (l[estado.pos.rede] || "").trim().toLowerCase();
    if (!REDES_NO_DOWNLOAD.has(rede)) return false;
    if (rede === "instagram" && LINK_STORIES.test((l[estado.pos.link] || "").trim())) return false;
    return true;
  };

  const $ = (id) => document.getElementById(id);
  const fmtNum = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const fmtData = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const fmtDataLonga = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

  const estado = {
    manifest: null,
    pos: {},
    cache: new Map(),
    linhas: [],
    ordem: { col: "repercussao_composta", desc: true },
    pagina: 0,
    ini: null, fim: null,   // período aplicado (null/null = todo o período)
    pedido: 0,
  };

  // ------------------------------ datas (ISO yyyy-mm-dd, sempre UTC) ------------------------------ //
  const iso = (d) => d.toISOString().slice(0, 10);
  const dataUTC = (s) => new Date(s + "T00:00:00Z");
  const hojeUTC = () => { const h = new Date(); return new Date(Date.UTC(h.getFullYear(), h.getMonth(), h.getDate())); };
  const somaDias = (d, n) => new Date(d.getTime() + n * 864e5);
  const pad = (n) => String(n).padStart(2, "0");
  const chaveMes = (a, m) => `${a}-${pad(m + 1)}`;

  // ------------------------------ períodos prontos ------------------------------ //
  const PRESETS = [
    { id: "custom", rotulo: "Personalizado" },
    { id: "hoje", rotulo: "Hoje", faixa: (h) => [h, h] },
    { id: "ontem", rotulo: "Ontem", faixa: (h) => [somaDias(h, -1), somaDias(h, -1)] },
    { id: "7", rotulo: "Últimos 7 dias", faixa: (h) => [somaDias(h, -6), h] },
    { id: "30", rotulo: "Últimos 30 dias", faixa: (h) => [somaDias(h, -29), h] },
    { id: "90", rotulo: "Últimos 90 dias", faixa: (h) => [somaDias(h, -89), h] },
    { id: "mes", rotulo: "Este mês", faixa: (h) => [new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth(), 1)), h] },
    { id: "mes-ant", rotulo: "Mês passado", faixa: (h) => [
      new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() - 1, 1)), new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth(), 0))] },
    { id: "ano", rotulo: "Este ano", faixa: (h) => [new Date(Date.UTC(h.getUTCFullYear(), 0, 1)), h] },
    { id: "365", rotulo: "Últimos 12 meses", faixa: (h) => [somaDias(h, -364), h] },
    { id: "tudo", rotulo: "Todo o período" },
  ];
  const presetPorId = (id) => PRESETS.find((p) => p.id === id);

  // ------------------------------ dados ------------------------------ //
  async function baixarJSON(caminho) {
    const r = await fetch(caminho, { cache: "no-cache" });
    if (!r.ok) throw new Error(`${caminho}: HTTP ${r.status}`);
    return r.json();
  }

  function particoesDoIntervalo(ini, fim) {
    return estado.manifest.particoes.filter((p) => {
      if (p.id === "sem-data") return ini === null && fim === null;
      return (!ini || p.id >= ini.slice(0, 7)) && (!fim || p.id <= fim.slice(0, 7));
    });
  }

  function carregarParticao(p) {
    if (!estado.cache.has(p.id)) {
      const promessa = baixarJSON(`dados/${p.arquivo}?v=${encodeURIComponent(estado.manifest.gerado_em)}`);
      promessa.catch(() => estado.cache.delete(p.id));
      estado.cache.set(p.id, promessa);
    }
    return estado.cache.get(p.id);
  }

  async function aplicarPeriodo(ini, fim) {
    const pedido = ++estado.pedido;
    estado.ini = ini; estado.fim = fim;
    $("periodo-rotulo").textContent = ini === null && fim === null
      ? "Todo o período"
      : `${fmtDataLonga.format(dataUTC(ini))} - ${fmtDataLonga.format(dataUTC(fim))}`;
    const particoes = particoesDoIntervalo(ini, fim);
    status(`Carregando ${fmtNum.format(particoes.reduce((s, p) => s + p.linhas, 0))} linhas…`);
    $("exportar").disabled = true;
    try {
      const blocos = await Promise.all(particoes.map(carregarParticao));
      if (pedido !== estado.pedido) return;
      const d = estado.pos.data;
      // a tela mostra só posts ligados a uma proposição (Prop 1 ou Prop 2)
      estado.linhas = blocos.flat().filter((l) =>
        (temProposicao(l[estado.pos.prop1]) || temProposicao(l[estado.pos.prop2])) &&
        (ini === null && fim === null ? true : l[d] !== null && l[d] >= ini && l[d] <= fim));
      ordenar();
      estado.pagina = 0;
      status("");
      desenhar();
    } catch (erro) {
      if (pedido === estado.pedido) status(`Não foi possível carregar os dados (${erro.message}).`, true);
    }
  }

  function ordenar() {
    const { col, desc } = estado.ordem;
    const i = estado.pos[col];
    const sentido = desc ? -1 : 1;
    const texto = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });
    estado.linhas.sort((a, b) => {
      const x = a[i], y = b[i];
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // vazios sempre no fim
      return sentido * (typeof x === "number" ? x - y : texto.compare(x, y));
    });
  }

  // ------------------------------ tabela ------------------------------ //
  function status(msg, erro = false) {
    const el = $("status");
    el.textContent = msg;
    el.classList.toggle("erro", erro);
  }

  function celula(col, valor) {
    const td = document.createElement("td");
    if (col.tipo === "num") td.className = "num";
    if (valor === null || valor === undefined) { td.textContent = "null"; return td; }
    if (col.tipo === "num") td.textContent = fmtNum.format(valor);
    else if (col.tipo === "data") td.textContent = fmtData.format(dataUTC(valor));
    else if (col.tipo === "link" && /^https?:\/\//i.test(valor)) {
      const a = document.createElement("a");
      a.href = valor; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = valor;
      td.appendChild(a);
    } else td.textContent = valor;
    td.title = td.textContent;
    return td;
  }

  function desenharCabecalho() {
    const tr = $("cabecalho-tabela");
    tr.replaceChildren();
    const idx = document.createElement("th");
    idx.className = "idx";
    tr.appendChild(idx);
    for (const col of COLUNAS) {
      const th = document.createElement("th");
      th.style.width = `${col.largura}px`;
      if (col.tipo === "num") th.className = "num";
      th.textContent = col.rotulo;
      th.scope = "col";
      if (estado.ordem.col === col.id) {
        const seta = document.createElement("span");
        seta.className = "seta";
        seta.textContent = estado.ordem.desc ? "▼" : "▲";
        th.appendChild(seta);
        th.setAttribute("aria-sort", estado.ordem.desc ? "descending" : "ascending");
      }
      th.addEventListener("click", () => {
        estado.ordem = estado.ordem.col === col.id
          ? { col: col.id, desc: !estado.ordem.desc }
          : { col: col.id, desc: col.tipo === "num" || col.tipo === "data" };
        ordenar();
        estado.pagina = 0;
        desenhar();
      });
      tr.appendChild(th);
    }
  }

  function desenhar() {
    desenharCabecalho();
    const total = estado.linhas.length;
    const inicio = estado.pagina * POR_PAGINA;
    const pagina = estado.linhas.slice(inicio, inicio + POR_PAGINA);
    const frag = document.createDocumentFragment();
    pagina.forEach((linha, k) => {
      const tr = document.createElement("tr");
      const n = document.createElement("td");
      n.className = "idx";
      n.textContent = `${inicio + k + 1}.`;
      tr.appendChild(n);
      for (const col of COLUNAS) tr.appendChild(celula(col, linha[estado.pos[col.id]]));
      frag.appendChild(tr);
    });
    $("corpo").replaceChildren(frag);

    const tot = $("totais");
    tot.replaceChildren();
    tot.appendChild(document.createElement("td"));
    COLUNAS.forEach((col, k) => {
      const td = document.createElement("td");
      if (col.total) {
        const i = estado.pos[col.id];
        td.className = "num";
        td.textContent = fmtNum.format(estado.linhas.reduce((s, l) => s + (l[i] ?? 0), 0));
      } else if (COLUNAS[k + 1]?.total) td.textContent = "Total geral";
      tot.appendChild(td);
    });

    $("pagina-info").textContent = total
      ? `${fmtNum.format(inicio + 1)} - ${fmtNum.format(inicio + pagina.length)} / ${fmtNum.format(total)}`
      : "Nenhuma linha no período";
    $("anterior").disabled = estado.pagina === 0;
    $("proxima").disabled = inicio + POR_PAGINA >= total;
    $("exportar").disabled = total === 0;
  }

  // ------------------------------ seletor de período ------------------------------ //
  const rascunho = { ini: null, fim: null, preset: "custom", vIni: null, vFim: null }; // v* = {a, m} mês visível

  function mesDe(isoData) { const d = dataUTC(isoData); return { a: d.getUTCFullYear(), m: d.getUTCMonth() }; }

  function desenharCalendario(el, lado) {
    const ehIni = lado === "ini";
    const v = ehIni ? rascunho.vIni : rascunho.vFim;
    const hoje = iso(hojeUTC());
    el.replaceChildren();

    const titulo = document.createElement("div");
    titulo.className = "cal-titulo";
    titulo.textContent = ehIni ? "Data inicial" : "Data final";

    const nav = document.createElement("div");
    nav.className = "cal-nav";
    const seletores = document.createElement("div");
    seletores.className = "seletores";
    const selMes = document.createElement("select");
    selMes.setAttribute("aria-label", "Mês");
    MESES.forEach((nome, i) => selMes.add(new Option(nome.slice(0, 3), i, false, i === v.m)));
    const selAno = document.createElement("select");
    selAno.setAttribute("aria-label", "Ano");
    const anoMin = Math.min(2017, v.a), anoMax = Math.max(hojeUTC().getUTCFullYear() + 1, v.a);
    for (let a = anoMin; a <= anoMax; a++) selAno.add(new Option(a, a, false, a === v.a));
    const mover = (a, m) => {
      const data = new Date(Date.UTC(a, m, 1));
      const novo = { a: data.getUTCFullYear(), m: data.getUTCMonth() };
      if (ehIni) rascunho.vIni = novo; else rascunho.vFim = novo;
      desenharCalendario(el, lado);
    };
    selMes.addEventListener("change", () => mover(v.a, Number(selMes.value)));
    selAno.addEventListener("change", () => mover(Number(selAno.value), v.m));
    seletores.append(selMes, selAno);

    const setas = document.createElement("div");
    setas.className = "setas";
    const ant = document.createElement("button");
    ant.type = "button"; ant.textContent = "‹"; ant.setAttribute("aria-label", "Mês anterior");
    ant.addEventListener("click", () => mover(v.a, v.m - 1));
    const prox = document.createElement("button");
    prox.type = "button"; prox.textContent = "›"; prox.setAttribute("aria-label", "Próximo mês");
    prox.addEventListener("click", () => mover(v.a, v.m + 1));
    setas.append(ant, prox);
    nav.append(seletores, setas);

    const grade = document.createElement("div");
    grade.className = "cal-grade";
    SEMANA.forEach((s) => { const c = document.createElement("div"); c.className = "dia-semana"; c.textContent = s; grade.appendChild(c); });
    const mes = document.createElement("div");
    mes.className = "cal-mes";
    mes.textContent = MESES[v.m].slice(0, 3);
    grade.appendChild(mes);

    const primeiro = new Date(Date.UTC(v.a, v.m, 1));
    for (let i = 0; i < primeiro.getUTCDay(); i++) grade.appendChild(document.createElement("div"));
    const diasNoMes = new Date(Date.UTC(v.a, v.m + 1, 0)).getUTCDate();
    for (let dia = 1; dia <= diasNoMes; dia++) {
      const dataIso = `${chaveMes(v.a, v.m)}-${pad(dia)}`;
      const b = document.createElement("button");
      b.type = "button"; b.className = "dia"; b.textContent = dia;
      if (dataIso === hoje) b.classList.add("hoje");
      if (rascunho.ini && rascunho.fim && dataIso > rascunho.ini && dataIso < rascunho.fim) b.classList.add("no-intervalo");
      if (dataIso === (ehIni ? rascunho.ini : rascunho.fim)) b.classList.add("extremo");
      b.addEventListener("click", () => escolherDia(lado, dataIso));
      grade.appendChild(b);
    }
    el.append(titulo, nav, grade);
  }

  function desenharCalendarios() {
    desenharCalendario($("cal-ini"), "ini");
    desenharCalendario($("cal-fim"), "fim");
  }

  function escolherDia(lado, dataIso) {
    if (lado === "ini") { rascunho.ini = dataIso; if (!rascunho.fim || rascunho.fim < dataIso) rascunho.fim = dataIso; }
    else { rascunho.fim = dataIso; if (!rascunho.ini || rascunho.ini > dataIso) rascunho.ini = dataIso; }
    definirPreset("custom");
    desenharCalendarios();
  }

  function definirPreset(id) {
    rascunho.preset = id;
    $("auto-rotulo").textContent = presetPorId(id).rotulo;
    for (const li of $("auto-menu").children) li.setAttribute("aria-selected", String(li.dataset.id === id));
  }

  function escolherPreset(id) {
    const p = presetPorId(id);
    if (id === "tudo") {
      rascunho.ini = estado.manifest.dados_desde || iso(hojeUTC());
      rascunho.fim = estado.manifest.dados_ate || iso(hojeUTC());
    } else if (p.faixa) {
      const [a, b] = p.faixa(hojeUTC());
      rascunho.ini = iso(a); rascunho.fim = iso(b);
    }
    rascunho.vIni = mesDe(rascunho.ini);
    rascunho.vFim = mesDe(rascunho.fim);
    definirPreset(id);
    fecharMenuAuto();
    desenharCalendarios();
  }

  function fecharMenuAuto() { $("auto-menu").hidden = true; $("auto-botao").setAttribute("aria-expanded", "false"); }

  function abrirPopup() {
    // o rascunho parte do período aplicado
    const todo = estado.ini === null && estado.fim === null;
    rascunho.ini = todo ? (estado.manifest.dados_desde || iso(hojeUTC())) : estado.ini;
    rascunho.fim = todo ? (estado.manifest.dados_ate || iso(hojeUTC())) : estado.fim;
    rascunho.vIni = mesDe(rascunho.ini);
    rascunho.vFim = mesDe(rascunho.fim);
    definirPreset(estado.presetAplicado || "custom");
    desenharCalendarios();
    $("periodo-popup").hidden = false;
    $("periodo-botao").setAttribute("aria-expanded", "true");
  }

  function fecharPopup() {
    $("periodo-popup").hidden = true;
    $("periodo-botao").setAttribute("aria-expanded", "false");
    fecharMenuAuto();
  }

  function aplicarRascunho() {
    estado.presetAplicado = rascunho.preset;
    const todo = rascunho.preset === "tudo";
    fecharPopup();
    aplicarPeriodo(todo ? null : rascunho.ini, todo ? null : rascunho.fim);
  }

  function iniciarSeletor() {
    const menu = $("auto-menu");
    for (const p of PRESETS) {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.dataset.id = p.id;
      li.textContent = p.rotulo;
      li.addEventListener("click", () => (p.id === "custom" ? (definirPreset("custom"), fecharMenuAuto()) : escolherPreset(p.id)));
      menu.appendChild(li);
    }
    $("periodo-botao").addEventListener("click", () => ($("periodo-popup").hidden ? abrirPopup() : fecharPopup()));
    $("auto-botao").addEventListener("click", () => {
      const abrir = menu.hidden;
      menu.hidden = !abrir;
      $("auto-botao").setAttribute("aria-expanded", String(abrir));
    });
    $("cancelar").addEventListener("click", fecharPopup);
    $("aplicar").addEventListener("click", aplicarRascunho);
    document.addEventListener("mousedown", (e) => {
      if (!$("periodo-popup").hidden && !$("periodo-box").contains(e.target)) fecharPopup();
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharPopup(); });
  }

  // ------------------------------ exportação XLSX ------------------------------ //
  /* Download no formato do modelo da equipe (planilha "Ecossistema_Tabela"):
   *  - 9 colunas, sem "Rede Local Post", na mesma ordem da tela;
   *  - só redes de REDES_NO_DOWNLOAD, sem Stories do Instagram, e só posts com Prop 1 ou Prop 2;
   *  - mesmo post em mais de uma linha (rede + link) vira uma linha só, com as métricas SOMADAS;
   *  - data como texto ("2 de dez. de 2026");
   *  - ordem decrescente de Repercussão Composta (vazios no fim).
   * A tela já traz só posts com proposição; as demais regras acima valem apenas no download. */
  const COLUNAS_DOWNLOAD = COLUNAS.filter((c) => c.id !== "rede_local");
  const METRICAS = ["alcance", "interacoes", "repercussao_composta"];
  const temProposicao = (v) => v !== null && v !== undefined && String(v).trim() !== "" && String(v).trim().toLowerCase() !== "null";

  function somar(a, b) {
    if (a === null || a === undefined) return b ?? null;
    if (b === null || b === undefined) return a;
    return Math.round((a + b) * 1e4) / 1e4;
  }

  function montarDownload(origem) {
    const P = estado.pos;
    const grupos = new Map();
    for (const l of origem) {
      if (!entraNoDownload(l) || !(temProposicao(l[P.prop1]) || temProposicao(l[P.prop2]))) continue;
      const chave = `${(l[P.rede] || "").trim()}\u0001${(l[P.link] || "").trim().replace(/\/+$/, "")}`;
      const atual = grupos.get(chave);
      if (!atual) { grupos.set(chave, l.slice()); continue; }
      for (const m of METRICAS) atual[P[m]] = somar(atual[P[m]], l[P[m]]);
    }
    const ir = P.repercussao_composta;
    const juntas = [...grupos.values()].sort((a, b) => {
      const x = a[ir], y = b[ir];
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      return y - x;
    });
    const linhas = juntas.map((l) => COLUNAS_DOWNLOAD.map((c) =>
      c.tipo === "data" ? (l[P.data] ? fmtData.format(dataUTC(l[P.data])) : null) : l[P[c.id]]));
    const colunas = COLUNAS_DOWNLOAD.map((c, j) => ({ ...c, tipo: c.tipo === "data" ? undefined : c.tipo, pos: j }));
    return { colunas, linhas };
  }

  async function exportarXLSX() {
    const botao = $("exportar");
    botao.disabled = true;
    const rotuloOriginal = botao.textContent;
    botao.textContent = "Gerando…";
    try {
      const { colunas, linhas } = montarDownload(estado.linhas);
      if (linhas.length === 0) throw new Error("nenhuma linha com proposição no período (após as exclusões de rede e Stories)");
      const blob = await window.gerarXLSX(colunas, linhas, "Extração");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `extracao_redes_${estado.ini || "inicio"}_a_${estado.fim || "fim"}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (erro) {
      status(`Não foi possível gerar o XLSX (${erro.message}).`, true);
    } finally {
      botao.textContent = rotuloOriginal;
      botao.disabled = estado.linhas.length === 0;
    }
  }

  // ------------------------------ início ------------------------------ //
  async function iniciar() {
    iniciarSeletor();
    $("anterior").addEventListener("click", () => { estado.pagina--; desenhar(); });
    $("proxima").addEventListener("click", () => { estado.pagina++; desenhar(); });
    $("exportar").addEventListener("click", exportarXLSX);
    try {
      estado.manifest = await baixarJSON(`dados/manifest.json?t=${Date.now()}`);
    } catch (erro) {
      return status(`Não foi possível ler dados/manifest.json (${erro.message}).`, true);
    }
    estado.manifest.colunas.forEach((c, i) => { estado.pos[c] = i; });
    const ate = estado.manifest.dados_ate;
    $("dados-ate").textContent = ate ? fmtDataLonga.format(dataUTC(ate)) : "—";

    const [a, b] = presetPorId("mes").faixa(hojeUTC()); // padrão: mês atual (dia 1 até hoje)
    estado.presetAplicado = "mes";
    aplicarPeriodo(iso(a), iso(b));
  }

  iniciar();
})();
