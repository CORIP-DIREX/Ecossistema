/* Extração Dados Redes Sociais - Ecossistema
 * Lê dados/manifest.json e baixa só as partições mensais do período escolhido.
 * Contrato das linhas: manifest.colunas (gerado por src/carga.py).
 */
(() => {
  "use strict";

  const POR_PAGINA = 100;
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

  const $ = (id) => document.getElementById(id);
  const fmtNum = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const fmtData = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const fmtDataLonga = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

  const estado = {
    manifest: null,
    pos: {},           // id da coluna -> posição no array da linha
    cache: new Map(),  // id da partição -> Promise<linhas>
    linhas: [],        // linhas filtradas e ordenadas
    ordem: { col: "repercussao_composta", desc: true },
    pagina: 0,
    ini: null, fim: null,
    pedido: 0,         // descarta respostas de pedidos antigos
  };

  // ------------------------------ datas ------------------------------ //
  const iso = (d) => d.toISOString().slice(0, 10);
  const hojeUTC = () => { const h = new Date(); return new Date(Date.UTC(h.getFullYear(), h.getMonth(), h.getDate())); };
  const menosDias = (d, n) => new Date(d.getTime() - n * 864e5);
  const dataUTC = (s) => new Date(s + "T00:00:00Z");

  function intervaloDoPeriodo(valor) {
    const hoje = hojeUTC();
    if (valor === "tudo") return [null, null];
    if (valor === "custom") return [$("data-ini").value || null, $("data-fim").value || null];
    if (valor === "ano") return [`${hoje.getUTCFullYear()}-01-01`, iso(hoje)];
    return [iso(menosDias(hoje, Number(valor) - 1)), iso(hoje)];
  }

  // ---------------------------- dados ---------------------------- //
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
      promessa.catch(() => estado.cache.delete(p.id)); // permite nova tentativa
      estado.cache.set(p.id, promessa);
    }
    return estado.cache.get(p.id);
  }

  async function aplicarPeriodo() {
    const [ini, fim] = intervaloDoPeriodo($("periodo").value);
    if (ini && fim && ini > fim) return status("A data inicial é posterior à final.", true);
    const pedido = ++estado.pedido;
    const particoes = particoesDoIntervalo(ini, fim);
    const esperado = particoes.reduce((s, p) => s + p.linhas, 0);
    status(`Carregando ${fmtNum.format(esperado)} linhas…`);
    $("exportar").disabled = true;
    try {
      const blocos = await Promise.all(particoes.map(carregarParticao));
      if (pedido !== estado.pedido) return;
      const d = estado.pos.data;
      estado.linhas = blocos.flat().filter((l) =>
        ini === null && fim === null ? true : l[d] !== null && (!ini || l[d] >= ini) && (!fim || l[d] <= fim));
      estado.ini = ini; estado.fim = fim;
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

  // ---------------------------- tela ---------------------------- //
  function status(msg, erro = false) {
    const el = $("status");
    el.textContent = msg;
    el.classList.toggle("erro", erro);
  }

  function celula(col, valor) {
    const td = document.createElement("td");
    if (col.tipo === "num") td.className = "num";
    if (valor === null || valor === undefined) {
      td.textContent = "null";
      return td;
    }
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

    // total geral (sobre todo o período filtrado, não só a página)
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

  // ---------------------------- exportação ---------------------------- //
  function campoCSV(col, valor) {
    if (valor === null || valor === undefined) return "";
    let s = col.tipo === "num" ? String(valor).replace(".", ",") : String(valor);
    if (col.tipo === "data") s = fmtDataLonga.format(dataUTC(valor));
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportarCSV() {
    const linhas = [COLUNAS.map((c) => campoCSV({}, c.rotulo)).join(";")];
    for (const l of estado.linhas) linhas.push(COLUNAS.map((c) => campoCSV(c, l[estado.pos[c.id]])).join(";"));
    const blob = new Blob(["﻿" + linhas.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `extracao_redes_${estado.ini || "inicio"}_a_${estado.fim || "fim"}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------------------------- início ---------------------------- //
  async function iniciar() {
    try {
      estado.manifest = await baixarJSON(`dados/manifest.json?t=${Date.now()}`);
    } catch (erro) {
      return status(`Não foi possível ler dados/manifest.json (${erro.message}).`, true);
    }
    estado.manifest.colunas.forEach((c, i) => { estado.pos[c] = i; });
    const ate = estado.manifest.dados_ate;
    $("dados-ate").textContent = ate ? fmtDataLonga.format(dataUTC(ate)) : "—";

    const hoje = iso(hojeUTC());
    $("data-fim").value = hoje;
    $("data-ini").value = iso(menosDias(hojeUTC(), 89));
    $("periodo").addEventListener("change", () => {
      $("intervalo").hidden = $("periodo").value !== "custom";
      aplicarPeriodo();
    });
    $("data-ini").addEventListener("change", aplicarPeriodo);
    $("data-fim").addEventListener("change", aplicarPeriodo);
    $("anterior").addEventListener("click", () => { estado.pagina--; desenhar(); });
    $("proxima").addEventListener("click", () => { estado.pagina++; desenhar(); });
    $("exportar").addEventListener("click", exportarCSV);
    aplicarPeriodo();
  }

  iniciar();
})();
