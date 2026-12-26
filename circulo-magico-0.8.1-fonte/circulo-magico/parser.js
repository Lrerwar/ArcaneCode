const { lerGrupos } = require('./grupos');
// Parser simples de C#: using, classes, funções, variáveis e ligações. Protótipo.
function mascarar(code) {
  // apaga comentários e textos mantendo as posições; preserva o {x} de $"..."
  return code.replace(
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|\$?@\$?"(?:""|[^"])*"|\$?"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])+'/g,
    m => /^@?\$/.test(m)
      ? m.replace(/\{\{|\}\}|\{[^{}"]*\}|[^\n]/g, x => x.length > 2 || (x.length === 2 && x[0] === '{' && x[1] === '}') ? x : x.replace(/[^\n]/g, ' '))
      : m.replace(/[^\n]/g, ' '));
}

function fechar(s, i) { // posição do } que fecha o { em i
  for (let n = 0; i < s.length; i++) {
    if (s[i] === '{') n++;
    else if (s[i] === '}' && --n === 0) return i;
  }
  return -1;
}

function membros(limpo, de, ate) {
  const lista = [];
  let ini = de;
  const guardar = (fim, cab, temBloco) => {
    const texto = limpo.slice(ini, fim);
    const inicio = ini + texto.length - texto.trimStart().length;
    ini = fim;
    cab = cab.replace(/^(\s*\[[^\]]*\])+/, '').trim();
    if (!cab || /\b(class|struct|interface|enum|record|delegate)\b/.test(cab)) return;
    const antes = cab.split(/=(?!>)|=>/)[0];
    const funcao = antes.includes('(');
    const nome = (funcao ? antes.match(/([\p{L}\p{N}_]+)\s*(?:<[^()]*>)?\s*\(/u) : antes.match(/([\p{L}\p{N}_]+)\s*$/u))?.[1];
    if (!nome) return;
    const seta = texto.indexOf('=>'), chave = texto.indexOf('{');
    const c = temBloco ? chave : seta;
    lista.push({ nome, tipo: funcao ? 'funcao' : 'variavel', inicio, fim,
      corpo: c >= 0 ? limpo.slice(fim - texto.length + c, fim) : '' });
  };
  for (let i = de; i < ate; i++) {
    if (limpo[i] === '{') {
      const f = fechar(limpo, i);
      if (f < 0) break;
      const cab = limpo.slice(ini, i);
      // { de inicializador (= new X { ... }) ou de lambda continua até o ;
      if (!/=/.test(cab)) guardar(f + 1, cab, true);
      i = f;
    } else if (limpo[i] === ';') {
      guardar(i + 1, limpo.slice(ini, i), false);
    }
  }
  return lista;
}

function ligacoes(lista) {
  const res = [];
  lista.forEach((origem, de) => {
    if (!origem.corpo) return;
    lista.forEach((alvo, para) => {
      if (de === para) return;
      const re2 = new RegExp('(?<![\\p{L}\\p{N}_])this\\.' + alvo.nome + '(?![\\p{L}\\p{N}_])|(?<![\\p{L}\\p{N}_.])' + alvo.nome + '(?![\\p{L}\\p{N}_])', 'gu');
      let le = false, altera = false;
      for (const m of origem.corpo.matchAll(re2)) {
        const antes = origem.corpo.slice(0, m.index);
        const depois = origem.corpo.slice(m.index + m[0].length);
        if (alvo.tipo === 'variavel' && (/(\+\+|--|\b(ref|out))\s*$/.test(antes) ||
            /^\s*(\[[^\]]*\]\s*)?(=(?![=>])|(\+|-|\*|\/|%|&|\||\^|\?\?|<<|>>)=|\+\+|--)/.test(depois))) altera = true;
        else le = true;
      }
      if (altera) res.push({ de, para, tipo: 'altera' });
      else if (le) res.push({ de, para, tipo: alvo.tipo === 'funcao' ? 'chama' : 'usa' });
    });
  });
  return res;
}

// nomes depois do ":" na declaração da classe (sem genéricos, parâmetros e namespace)
function bases(cabecalho) {
  let s = cabecalho, antes;
  do { antes = s; s = s.replace(/<[^<>]*>|\([^()]*\)/g, ''); } while (s !== antes);
  s = s.split(/\bwhere\b/)[0].replace(/::/g, '.');
  const i = s.indexOf(':');
  return i < 0 ? [] : s.slice(i + 1).split(',').map(x => x.trim().split('.').pop()).filter(Boolean);
}

function analisar(code) {
  const limpo = mascarar(code);
  const bibliotecas = [], classes = [];
  for (const m of limpo.matchAll(/^[ \t]*(?:global\s+)?using\s+(?:static\s+)?([\w.]+(?:\s*=\s*[\w.<>]+)?)\s*;/gm)) {
    const inicio = m.index + m[0].indexOf(m[1]);
    bibliotecas.push({ nome: m[1], inicio, fim: inicio + m[1].length });
  }
  for (const m of limpo.matchAll(/\bclass\s+([\p{L}\p{N}_]+)[^{;]*\{/gu)) {
    if (m[1] === 'where') continue;
    const inicio = m.index + m[0].length;
    const fim = fechar(limpo, inicio - 1);
    if (fim < 0) continue;
    const lista = membros(limpo, inicio, fim);
    const ligs = ligacoes(lista);
    lista.forEach(x => delete x.corpo);
    const parcial = /\bpartial\s+$/.test(limpo.slice(0, m.index));
    const declIni = limpo.lastIndexOf('\n', m.index) + 1;
    classes.push({ nome: m[1], inicio, fim, declIni, declFim: fim + 1, parcial, bases: bases(m[0].slice(m[0].indexOf(m[1]) + m[1].length, -1)),
      membros: lista, ligacoes: ligs });
  }
  for (const c of classes) c.grupos = lerGrupos(code, c, classes);
  return { bibliotecas, classes };
}
module.exports = { analisar };
