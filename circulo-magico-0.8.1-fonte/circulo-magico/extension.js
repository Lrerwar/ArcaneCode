const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const { analisar } = require('./parser');
const { resolverHeranca } = require('./heranca');
const { gravarGrupos } = require('./grupos');

// texto dos outros .cs do projeto e da pasta do arquivo (usa a versão aberta no editor, se houver)
async function outrosArquivos(document) {
  const uris = new Map();
  for (const u of await vscode.workspace.findFiles('**/*.cs', '**/{bin,obj,node_modules}/**', 3000)) uris.set(u.toString(), u);
  if (document.uri.scheme === 'file') {
    const pasta = path.dirname(document.uri.fsPath);
    for (const nome of fs.readdirSync(pasta)) if (nome.endsWith('.cs')) {
      const u = vscode.Uri.file(path.join(pasta, nome));
      uris.set(u.toString(), u);
    }
  }
  uris.delete(document.uri.toString());
  const lidos = await Promise.all([...uris].map(async ([chave, u]) => {
    try {
      const aberto = vscode.workspace.textDocuments.find(d => d.uri.toString() === chave);
      return { uri: chave, texto: aberto ? aberto.getText() : new TextDecoder().decode(await vscode.workspace.fs.readFile(u)) };
    } catch { return null; }
  }));
  return lidos.filter(Boolean);
}

exports.activate = context => {
  const abrirCom = visao => uri => {
    uri = uri || vscode.window.activeTextEditor?.document.uri
      || vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri;
    if (uri) vscode.commands.executeCommand('vscode.openWith', uri, visao);
  };
  context.subscriptions.push(
    vscode.commands.registerCommand('circulo.abrir', abrirCom('circulo.magico')),
    vscode.commands.registerCommand('circulo.codigo', abrirCom('default')));
  context.subscriptions.push(vscode.window.registerCustomEditorProvider('circulo.magico', {
    resolveCustomTextEditor(document, panel) {
      const pasta = vscode.Uri.joinPath(context.extensionUri, 'imagens');
      const fontes = vscode.Uri.joinPath(context.extensionUri, 'fontes');
      panel.webview.options = { enableScripts: true, localResourceRoots: [pasta, fontes] };

      // usa nome.png ou nome.svg da pasta imagens, se existir
      const imagem = nome => {
        for (const arquivo of [nome + '.png', nome + '.svg']) {
          const uri = vscode.Uri.joinPath(pasta, arquivo);
          if (fs.existsSync(uri.fsPath)) return panel.webview.asWebviewUri(uri).toString();
        }
      };

      let pedido = 0;
      const enviar = async () => {
        const meu = ++pedido;
        const code = document.getText(), versao = document.version;
        const analise = analisar(code);
        if (analise.classes.some(c => c.bases.length)) {
          let arquivos = [];
          try { arquivos = await outrosArquivos(document); } catch (e) { console.error(e); }
          if (meu !== pedido) return;                       // já existe um envio mais novo
          resolverHeranca(analise.classes, arquivos);
        }
        panel.webview.postMessage({
          code, versao,
          imagens: { fundo: imagem('fundo'), biblioteca: imagem('biblioteca') },
          ...analise
        });
      };

      // espera uma pausa na digitação antes de redesenhar
      let espera;
      const sub = vscode.workspace.onDidChangeTextDocument(e => {
        // outro .cs pode ser a classe herdada
        if (e.document !== document && !e.document.uri.path.endsWith('.cs')) return;
        clearTimeout(espera);
        espera = setTimeout(enviar, 200);
      });

      // ---------- editor normal ao lado ----------
      const ladoAberto = () => vscode.window.visibleTextEditors.filter(e =>
        e.viewColumn !== undefined && e.viewColumn !== panel.viewColumn && e.document.uri.path.endsWith('.cs'));
      const avisarLado = () => panel.webview.postMessage({ type:'lado', aberto: ladoAberto().length > 0 });
      const vigia = vscode.window.onDidChangeVisibleTextEditors(avisarLado);
      const marca = vscode.window.createTextEditorDecorationType({
        isWholeLine: true, backgroundColor: new vscode.ThemeColor('editor.rangeHighlightBackground')
      });
      const abrirLado = () => vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true });
      // leva o editor ao lado até o trecho; "focar" (clique) também põe o cursor lá
      let destino = 0;
      async function ir(msg) {
        const meu = ++destino;
        const abertos = ladoAberto();
        if (!abertos.length) return;
        const chave = msg.uri || document.uri.toString();
        let editor = abertos.find(e => e.document.uri.toString() === chave);
        if (!editor || msg.focar) {
          const doc = msg.uri ? await vscode.workspace.openTextDocument(vscode.Uri.parse(msg.uri)) : document;
          if (meu !== destino) return;
          editor = await vscode.window.showTextDocument(doc,
            { viewColumn: (editor || abertos[0]).viewColumn, preserveFocus: !msg.focar, preview: true });
        }
        const inicio = editor.document.positionAt(msg.inicio), fim = editor.document.positionAt(msg.fim);
        const trecho = new vscode.Range(inicio, fim);
        for (const e of abertos) e.setDecorations(marca, []);
        editor.setDecorations(marca, [trecho]);
        if (msg.focar) editor.selection = new vscode.Selection(inicio, inicio);
        editor.revealRange(trecho, msg.topo ? vscode.TextEditorRevealType.AtTop : vscode.TextEditorRevealType.InCenterIfOutsideViewport);
      }
      panel.onDidDispose(() => { clearTimeout(espera); sub.dispose(); vigia.dispose(); marca.dispose(); });

      panel.webview.onDidReceiveMessage(async msg => {
        if (msg.type === 'ready') { await enviar(); return avisarLado(); }
        if (msg.type === 'abrirLado') return abrirLado();
        if (msg.type === 'ir') return ir(msg).catch(e => console.error(e));
        if (msg.type === 'edit') return editar(msg);
        if (msg.type !== 'grupos') return;
        if (msg.versao !== document.version) {
          vscode.window.showWarningMessage('O arquivo mudou. Tente agrupar de novo.');
          return;
        }
        // grava os grupos como comentários na classe
        const code = document.getText(), { classes } = analisar(code);
        const classe = classes.find(c => c.inicio === msg.inicio);
        if (!classe) return;
        const novo = gravarGrupos(code, classe, classes, msg.tipo, msg.grupos);
        // troca só o trecho que mudou, para o desfazer (Ctrl+Z) ficar limpo
        let a = 0, b = 0;
        while (a < code.length && code[a] === novo[a]) a++;
        while (b < Math.min(code.length, novo.length) - a && code[code.length - 1 - b] === novo[novo.length - 1 - b]) b++;
        if (a === code.length - b && a === novo.length - b) return;
        await trocar(document, a, code.length - b, novo.slice(a, novo.length - b));
      });

      const trocar = (doc, inicio, fim, texto) => {
        const edit = new vscode.WorkspaceEdit();
        edit.replace(doc.uri, new vscode.Range(doc.positionAt(inicio), doc.positionAt(fim)), texto);
        return vscode.workspace.applyEdit(edit);
      };
      // edição feita na aba lateral: no arquivo aberto ou no script da classe herdada
      async function editar(msg) {
        let ok = false;
        try {
          const doc = msg.uri ? await vscode.workspace.openTextDocument(vscode.Uri.parse(msg.uri)) : document;
          const code = doc.getText();
          let inicio = msg.inicio;
          if (code.slice(inicio, inicio + msg.original.length) !== msg.original) {
            // o trecho mudou de lugar: só aceita se ainda existir igual e uma única vez
            inicio = code.indexOf(msg.original);
            if (inicio >= 0 && code.indexOf(msg.original, inicio + 1) >= 0) inicio = -1;
          }
          if (inicio < 0) {
            vscode.window.showWarningMessage('Esse trecho mudou no arquivo. Copie o que digitou e abra o código de novo.');
          } else {
            const sujo = doc.isDirty;
            ok = await trocar(doc, inicio, inicio + msg.original.length, msg.texto) !== false;
            // script de outra classe não fica aberto numa aba, por isso é salvo na hora
            if (ok && (msg.salvar || (msg.uri && !sujo))) await doc.save();
          }
        } catch (e) {
          vscode.window.showErrorMessage('Não foi possível editar: ' + e.message);
        }
        panel.webview.postMessage({ type:'resultado', ok });
      }

      // fonte embutida no HTML (não depende de carregar arquivo)
      const fonte = 'data:font/otf;base64,' + fs.readFileSync(path.join(context.extensionPath, 'fontes', 'younger-futhark.otf')).toString('base64');
      panel.webview.html = fs.readFileSync(path.join(context.extensionPath, 'circulo.html'), 'utf8').replace('__FONTE__', () => fonte);
    }
  }));
};
