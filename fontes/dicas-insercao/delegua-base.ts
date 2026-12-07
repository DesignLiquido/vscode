import * as vscode from 'vscode';
import { Const, Declaracao, FuncaoDeclaracao, Var } from '@designliquido/delegua/declaracoes';
import { Chamada } from '@designliquido/delegua/construtos';

import { desembrulharTipoFuncao } from '../analise-codigo/resolucao-tipos';

/** Tipos que não acrescentam informação e não geram dicas. */
const TIPOS_SEM_DICA = new Set(['qualquer', 'vazio', '']);

/**
 * Coluna (a partir de 0) logo após o nome do símbolo na linha, conferindo o texto
 * do documento. As colunas dos símbolos do lexador começam em 1.
 */
function colunaAposNome(linhaTexto: string, simbolo: any): number | undefined {
    const lexema: string = simbolo?.lexema;
    if (!lexema) {
        return undefined;
    }
    const inicioInformado = Number(simbolo.colunaInicio) - 1;
    if (inicioInformado >= 0 && linhaTexto.substring(inicioInformado, inicioInformado + lexema.length) === lexema) {
        return inicioInformado + lexema.length;
    }
    const encontrado = new RegExp(`(^|[^\\wÀ-ÿ])${lexema.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\wÀ-ÿ])`).exec(linhaTexto);
    return encontrado ? encontrado.index + encontrado[1].length + lexema.length : undefined;
}

/** Coluna (a partir de 0) logo após o `)` que fecha os parâmetros de uma função, na mesma linha. */
function colunaAposParametros(linhaTexto: string, colunaInicial: number): number | undefined {
    const abertura = linhaTexto.indexOf('(', colunaInicial);
    if (abertura < 0) {
        return undefined;
    }
    let profundidade = 0;
    for (let i = abertura; i < linhaTexto.length; i++) {
        if (linhaTexto[i] === '(') {
            profundidade++;
        } else if (linhaTexto[i] === ')') {
            profundidade--;
            if (profundidade === 0) {
                return i + 1;
            }
        }
    }
    return undefined;
}

function criarDica(linha: number, coluna: number, rotulo: string, espacoAntes: boolean): vscode.InlayHint {
    const dica = new vscode.InlayHint(new vscode.Position(linha, coluna), rotulo, vscode.InlayHintKind.Type);
    dica.paddingLeft = espacoAntes;
    return dica;
}

/**
 * Dicas de inserção (_inlay hints_) com os tipos inferidos: variáveis e constantes
 * declaradas sem tipo, e retornos de funções e métodos declarados sem tipo. Tipos
 * escritos no código não geram dicas. Percorre também corpos de funções, métodos
 * e blocos.
 * @param documento O documento aberto no VSCode.
 * @param declaracoes As declarações de primeiro nível do documento.
 */
export function declaracoesParaDicasInsercao(documento: vscode.TextDocument, declaracoes: Declaracao[]): vscode.InlayHint[] {
    const dicas: vscode.InlayHint[] = [];
    const hashesDocumento = new Set(declaracoes.map((declaracao: any) => declaracao?.hashArquivo).filter((hash) => hash !== undefined));
    const visitados = new Set<any>();

    const linhaDocumento = (simbolo: any): number | undefined => {
        const linha = Number(simbolo?.linha) - 1;
        return linha >= 0 && linha < documento.lineCount ? linha : undefined;
    };

    const visitarVariavel = (declaracao: Var | Const) => {
        if (declaracao.tipoExplicito || !declaracao.simbolo) {
            return;
        }
        const tipo = declaracao.inicializador instanceof Chamada
            ? desembrulharTipoFuncao(declaracao.tipo)
            : declaracao.tipo;
        const linha = linhaDocumento(declaracao.simbolo);
        if (!tipo || TIPOS_SEM_DICA.has(tipo) || linha === undefined) {
            return;
        }
        const linhaTexto = documento.lineAt(linha).text;
        const coluna = colunaAposNome(linhaTexto, declaracao.simbolo);
        if (coluna === undefined || /^\s*:/.test(linhaTexto.substring(coluna))) {
            return;
        }
        dicas.push(criarDica(linha, coluna, `: ${tipo}`, false));
    };

    const visitarFuncao = (declaracao: FuncaoDeclaracao) => {
        if (!declaracao.simbolo || declaracao.funcao?.tipoExplicito || declaracao.simbolo.lexema === 'construtor') {
            return;
        }
        const tipo = desembrulharTipoFuncao(declaracao.tipo || declaracao.funcao?.tipo || '');
        const linha = linhaDocumento(declaracao.simbolo);
        if (!tipo || TIPOS_SEM_DICA.has(tipo) || linha === undefined) {
            return;
        }
        const linhaTexto = documento.lineAt(linha).text;
        const colunaNome = colunaAposNome(linhaTexto, declaracao.simbolo);
        const coluna = colunaNome === undefined ? undefined : colunaAposParametros(linhaTexto, colunaNome);
        if (coluna === undefined || /^\s*(:|->)/.test(linhaTexto.substring(coluna))) {
            return;
        }
        dicas.push(criarDica(linha, coluna, `→ ${tipo}`, true));
    };

    const percorrer = (no: any, profundidade: number) => {
        if (!no || typeof no !== 'object' || visitados.has(no) || profundidade > 64) {
            return;
        }
        visitados.add(no);
        if (Array.isArray(no)) {
            for (const item of no) {
                percorrer(item, profundidade + 1);
            }
            return;
        }
        // Declarações de outros arquivos (por exemplo, classes importadas) não geram dicas.
        if (no.hashArquivo !== undefined && hashesDocumento.size && !hashesDocumento.has(no.hashArquivo)) {
            return;
        }
        if (no instanceof Var || no instanceof Const) {
            visitarVariavel(no);
        } else if (no instanceof FuncaoDeclaracao) {
            visitarFuncao(no);
        }
        for (const [chave, valor] of Object.entries(no)) {
            if (chave === 'simbolo' || chave === 'documentacao' || chave === 'decoradores') {
                continue;
            }
            if (valor && typeof valor === 'object') {
                percorrer(valor, profundidade + 1);
            }
        }
    };

    percorrer(declaracoes, 0);
    return dicas.sort((a, b) => a.position.line - b.position.line || a.position.character - b.position.character);
}
