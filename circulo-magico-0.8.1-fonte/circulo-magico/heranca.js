// Encontra a classe herdada de cada classe: no próprio arquivo ou nos outros .cs do projeto.
const { analisar } = require('./parser');

// junta as partes de uma classe "partial" (cada membro lembra de qual arquivo veio)
function juntar(achadas) {
  const partes = achadas[0].parcial ? achadas.filter(x => x.parcial) : [achadas[0]];
  const { nome, uri, inicio, fim, declIni, declFim } = partes[0];
  const res = { nome, uri, inicio, fim, declIni, declFim, membros: [], ligacoes: [], grupos: { funcoes: [], variaveis: [] } };
  if (partes.every(p => p.texto !== undefined)) res.texto = partes.map(p => p.texto).join('\n\n');
  res.somenteLeitura = partes.length > 1;                // texto juntado de vários trechos
  for (const c of partes) {
    for (const k in res.grupos) res.grupos[k].push(...(c.grupos?.[k] || []));
    const base = res.membros.length;
    res.membros.push(...c.membros.map(m => ({ ...m, uri: c.uri })));
    res.ligacoes.push(...c.ligacoes.map(l => ({ ...l, de: l.de + base, para: l.para + base })));
  }
  return res;
}

// arquivos: [{ uri, texto }] dos outros arquivos; uri indefinida = arquivo aberto no círculo
function resolverHeranca(classes, arquivos) {
  const cache = new Map();
  const classesDe = a => {
    if (!cache.has(a)) cache.set(a, analisar(a.texto).classes.map(c => ({ ...c, uri: a.uri, texto: a.texto.slice(c.declIni, c.declFim),
      membros: c.membros.map(m => ({ ...m, texto: a.texto.slice(m.inicio, m.fim) })) })));
    return cache.get(a);
  };
  const procurar = nome => {
    const aqui = classes.filter(c => c.nome === nome);
    if (aqui.length && !aqui[0].parcial) return juntar(aqui);
    const re = new RegExp('\\bclass\\s+' + nome + '(?![\\p{L}\\p{N}_])', 'u');
    const fora = arquivos.filter(a => re.test(a.texto)).flatMap(classesDe).filter(c => c.nome === nome);
    const todas = [...aqui, ...fora];
    return todas.length ? juntar(todas) : null;
  };
  for (const c of classes) {
    const nomes = (c.bases || []).filter(n => n !== c.nome && /^[\p{L}\p{N}_]+$/u.test(n));
    let heranca = null;
    for (const nome of nomes) if ((heranca = procurar(nome))) break;
    // não achou no projeto: mostra só o nome, a não ser que pareça interface (IAlgo)
    if (!heranca) {
      const nome = nomes.find(n => !/^I\p{Lu}/u.test(n));
      if (nome) heranca = { nome, externa: true, membros: [], ligacoes: [] };
    }
    c.heranca = heranca;
  }
  return classes;
}
module.exports = { resolverHeranca };
