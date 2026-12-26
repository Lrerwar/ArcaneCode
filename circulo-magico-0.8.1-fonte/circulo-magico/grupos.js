// Grupos manuais, guardados como comentários no começo da classe:
//   // @circulo funcoes "Combate": Lancar, Curar
//   // @circulo variaveis "Atributos": mana, vida
const LINHA = /^[ \t]*\/\/[ \t]*@circulo[ \t]+(funcoes|variaveis)[ \t]+"([^"\r\n]*)"[ \t]*:([^\r\n]*)(\r?\n|$)/gm;

// linhas de grupo de cada classe (as de uma classe aninhada ficam só com ela)
function linhasDaClasse(code, classe, classes) {
  const dentro = classes.filter(c => c !== classe && c.inicio > classe.inicio && c.fim < classe.fim);
  return [...code.matchAll(LINHA)].filter(m => m.index >= classe.inicio && m.index < classe.fim &&
    !dentro.some(c => m.index >= c.inicio && m.index < c.fim));
}

function lerGrupos(code, classe, classes) {
  const res = { funcoes: [], variaveis: [] };
  for (const m of linhasDaClasse(code, classe, classes))
    res[m[1]].push({ nome: m[2], membros: m[3].split(',').map(x => x.trim()).filter(Boolean) });
  return res;
}

// devolve o código com os grupos de um tipo (funcoes ou variaveis) da classe trocados
function gravarGrupos(code, classe, classes, tipo, grupos) {
  const todos = { ...lerGrupos(code, classe, classes), [tipo]: grupos };
  const eol = code.includes('\r\n') ? '\r\n' : '\n';
  let novo = code;
  for (const m of linhasDaClasse(code, classe, classes).reverse())
    novo = novo.slice(0, m.index) + novo.slice(m.index + m[0].length);
  const limpar = t => String(t).replace(/["\r\n]/g, '').trim();
  const recuoClasse = code.slice(code.lastIndexOf('\n', classe.declIni) + 1).match(/^[ \t]*/)[0];
  const bloco = ['funcoes', 'variaveis'].flatMap(k => todos[k].filter(g => g.membros.length).map(g =>
    `${eol}${recuoClasse}    // @circulo ${k} "${limpar(g.nome) || 'Grupo'}": ${g.membros.join(', ')}`)).join('');
  if (!bloco) return novo;
  const resto = novo.slice(classe.inicio);
  return novo.slice(0, classe.inicio) + bloco + (/^[ \t]*\r?\n/.test(resto) ? '' : eol) + resto;
}
module.exports = { lerGrupos, gravarGrupos };
