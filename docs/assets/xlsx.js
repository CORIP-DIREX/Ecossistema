/* Gerador mínimo de .xlsx (Office Open XML) sem dependências.
 * window.gerarXLSX(colunas, linhas, nomeAba) -> Promise<Blob>
 * colunas: [{ rotulo, largura, tipo: "data"|"num"|"link"|undefined, pos }]; linhas: arrays.
 * Texto vai como string inline (nunca é interpretado como fórmula). Texto vazio sai como "null", igual à tela;
 * número e data vazios ficam em branco. Compacta com
 * CompressionStream("deflate-raw") quando o navegador tem; senão grava sem compressão.
 */
(() => {
  "use strict";
  const enc = new TextEncoder();

  const TABELA_CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = TABELA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  const xml = (s) => String(s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")  // inválidos em XML 1.0
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function letra(i) { let s = ""; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; }
  const serial = (isoData) => Date.UTC(+isoData.slice(0, 4), +isoData.slice(5, 7) - 1, +isoData.slice(8, 10)) / 864e5 + 25569;

  // estilos: 0 padrão · 1 cabeçalho · 2 data · 3 inteiro (#.##0) · 4 decimal (#.##0,00) · 5 texto com quebra
  // (o texto longo com quebra fica contido na célula: sem isso ele vaza por cima das células vazias vizinhas)
  const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF07333A"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD7E6E8"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  async function comprimir(bytes) {
    if (typeof CompressionStream === "undefined") return null;
    const fluxo = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(fluxo).arrayBuffer());
  }

  async function zip(arquivos) {  // arquivos: [{ nome, texto }]
    const partes = [], central = [];
    let deslocamento = 0;
    const u16 = (v) => [v & 255, (v >>> 8) & 255];
    const u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const { nome, texto } of arquivos) {
      const dados = enc.encode(texto);
      const nomeBytes = enc.encode(nome);
      const comp = await comprimir(dados);
      const corpo = comp && comp.length < dados.length ? comp : dados;
      const metodo = corpo === dados ? 0 : 8;
      const crc = crc32(dados);
      const local = new Uint8Array([
        0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(metodo), ...u16(0), ...u16(0x21),
        ...u32(crc), ...u32(corpo.length), ...u32(dados.length), ...u16(nomeBytes.length), ...u16(0),
      ]);
      partes.push(local, nomeBytes, corpo);
      central.push(new Uint8Array([
        0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(metodo), ...u16(0), ...u16(0x21),
        ...u32(crc), ...u32(corpo.length), ...u32(dados.length), ...u16(nomeBytes.length),
        ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(deslocamento),
      ]), nomeBytes);
      deslocamento += local.length + nomeBytes.length + corpo.length;
    }
    const tamCentral = central.reduce((s, p) => s + p.length, 0);
    const fim = new Uint8Array([
      0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(arquivos.length), ...u16(arquivos.length),
      ...u32(tamCentral), ...u32(deslocamento), ...u16(0),
    ]);
    return new Blob([...partes, ...central, fim], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }

  window.gerarXLSX = async function gerarXLSX(colunas, linhas, nomeAba = "Dados") {
    const nCol = colunas.length;
    const ultima = `${letra(nCol - 1)}${linhas.length + 1}`;
    const cab = colunas.map((c, j) => `<c r="${letra(j)}1" s="1" t="inlineStr"><is><t>${xml(c.rotulo)}</t></is></c>`).join("");
    const cols = colunas.map((c, j) => {
      const larg = c.tipo === "data" ? 12 : c.tipo === "num" ? 16 : c.id === "descricao" ? 60 : c.tipo === "link" ? 45 : 16;
      return `<col min="${j + 1}" max="${j + 1}" width="${larg}" customWidth="1"/>`;
    }).join("");
    const corpo = new Array(linhas.length);
    for (let i = 0; i < linhas.length; i++) {
      const r = i + 2, l = linhas[i];
      let celulas = "";
      for (let j = 0; j < nCol; j++) {
        const c = colunas[j];
        let v = l[c.pos];
        if (v === null || v === undefined) {
          if (c.tipo === "num" || c.tipo === "data") continue;  // vazio: não quebra somas nem filtros de data
          v = "null";                                           // texto: igual à tela
        }
        const ref = `${letra(j)}${r}`;
        if (c.tipo === "data") celulas += `<c r="${ref}" s="2"><v>${serial(v)}</v></c>`;
        else if (c.tipo === "num") celulas += `<c r="${ref}" s="${Number.isInteger(v) ? 3 : 4}"><v>${v}</v></c>`;
        else celulas += `<c r="${ref}"${c.id === "descricao" ? ' s="5"' : ""} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
      }
      corpo[i] = `<row r="${r}" ht="15" customHeight="1">${celulas}</row>`;
    }
    const planilha = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/><cols>${cols}</cols>
<sheetData><row r="1" ht="32" customHeight="1">${cab}</row>${corpo.join("")}</sheetData>
<autoFilter ref="A1:${ultima}"/></worksheet>`;

    const aba = xml(nomeAba).slice(0, 31);
    return zip([
      { nome: "[Content_Types].xml", texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
      { nome: "_rels/.rels", texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { nome: "xl/workbook.xml", texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${aba}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
      { nome: "xl/_rels/workbook.xml.rels", texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { nome: "xl/styles.xml", texto: ESTILOS },
      { nome: "xl/worksheets/sheet1.xml", texto: planilha },
    ]);
  };
})();
