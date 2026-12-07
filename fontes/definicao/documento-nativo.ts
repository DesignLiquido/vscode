import * as vscode from 'vscode';

import primitivasDicionario from '@designliquido/delegua/bibliotecas/primitivas-dicionario';
import primitivasNumero from '@designliquido/delegua/bibliotecas/primitivas-numero';
import primitivasTexto from '@designliquido/delegua/bibliotecas/primitivas-texto';
import primitivasVetor from '@designliquido/delegua/bibliotecas/primitivas-vetor';
import { PrimitivaInterface } from '@designliquido/delegua/interfaces';

import { funcoesNativasDelegua } from '../bibliotecas/funcoes-nativas';
import { obterClassesNativas } from '../bibliotecas/classes-nativas';
import type { CategoriaPrimitiva } from '../analise-codigo/resolucao-tipos';

/**
 * Documentos somente leitura, gerados a partir do núcleo de Delégua, com as
 * assinaturas dos elementos nativos (métodos de primitivas, funções nativas e
 * classes nativas). Servem de destino para "Ir para definição" de elementos
 * que não têm código-fonte em Delégua.
 */

export const ESQUEMA_DOCUMENTO_NATIVO = 'delegua-nativo';

export type CategoriaNativa = CategoriaPrimitiva | 'funcoes' | 'classes';

interface DocumentoNativo {
    texto: string;
    /** Linha (a partir de 0) da declaração de cada elemento, pelo nome. */
    linhas: Map<string, number>;
}

const primitivasPorCategoria: { [categoria in CategoriaPrimitiva]: { [nome: string]: PrimitivaInterface } } = {
    texto: primitivasTexto,
    vetor: primitivasVetor,
    numero: primitivasNumero,
    dicionario: primitivasDicionario,
};

const nomesTiposPorCategoria: { [categoria in CategoriaPrimitiva]: string } = {
    texto: 'texto',
    vetor: 'vetor',
    numero: 'número',
    dicionario: 'dicionário',
};

const nomesArquivos: { [categoria in CategoriaNativa]: string } = {
    texto: 'texto.delegua',
    vetor: 'vetor.delegua',
    numero: 'numero.delegua',
    dicionario: 'dicionario.delegua',
    funcoes: 'funcoes.delegua',
    classes: 'classes.delegua',
};

const documentos = new Map<CategoriaNativa, DocumentoNativo>();

/** Comentário de documentação, linha a linha, a partir de um texto em Markdown. */
function comentarioDocumentacao(documentacao: string | undefined, recuo: string): string[] {
    const linhas = (documentacao || '')
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((linha) => linha.trimEnd())
        .filter((linha, indice, todas) => linha !== '' || (indice > 0 && todas[indice - 1] !== ''));
    // A documentação do núcleo termina com um título "Formas de uso" sem conteúdo.
    while (linhas.length && (linhas[linhas.length - 1] === '' || /^\s*#+\s*Formas de uso\s*$/i.test(linhas[linhas.length - 1]))) {
        linhas.pop();
    }
    if (!linhas.length) {
        return [];
    }
    return [`${recuo}/**`, ...linhas.map((linha) => `${recuo} * ${linha}`.trimEnd()), `${recuo} */`];
}

class ConstrutorDocumento {
    private readonly linhasTexto: string[] = [];
    private readonly linhasElementos = new Map<string, number>();

    adicionar(...linhas: string[]): void {
        this.linhasTexto.push(...linhas);
    }

    /** Adiciona a linha de declaração de um elemento, registrando onde ela está. */
    declarar(nome: string, linha: string): void {
        if (!this.linhasElementos.has(nome)) {
            this.linhasElementos.set(nome, this.linhasTexto.length);
        }
        this.linhasTexto.push(linha);
    }

    construir(): DocumentoNativo {
        return { texto: this.linhasTexto.join('\n') + '\n', linhas: this.linhasElementos };
    }
}

const cabecalho = [
    '// Gerado a partir do núcleo de Delégua. Somente leitura.',
    '// Elementos nativos não têm código-fonte em Delégua: este arquivo apenas descreve suas assinaturas.',
    '',
];

function gerarDocumentoPrimitivas(categoria: CategoriaPrimitiva): DocumentoNativo {
    const construtor = new ConstrutorDocumento();
    const nomeTipo = nomesTiposPorCategoria[categoria];
    construtor.adicionar(...cabecalho, `// Métodos nativos de valores do tipo \`${nomeTipo}\`.`, `tipo ${nomeTipo} {`);
    for (const [nome, primitiva] of Object.entries(primitivasPorCategoria[categoria])) {
        const parametros = (primitiva.argumentos || [])
            .map((argumento: any) =>
                `${argumento.nome}${argumento.obrigatorio === false ? '?' : ''}: ${argumento.tipo || 'qualquer'}`)
            .join(', ');
        construtor.adicionar('', ...comentarioDocumentacao(primitiva.documentacao, '    '));
        construtor.declarar(nome, `    ${nome}(${parametros}): ${primitiva.tipoRetorno || 'qualquer'}`);
    }
    construtor.adicionar('}');
    return construtor.construir();
}

function gerarDocumentoFuncoes(): DocumentoNativo {
    const construtor = new ConstrutorDocumento();
    construtor.adicionar(...cabecalho, '// Funções nativas de Delégua.');
    for (const funcao of funcoesNativasDelegua) {
        const formato = funcao.assinaturas?.[0]?.formato || `${funcao.nome}()`;
        construtor.adicionar('', ...comentarioDocumentacao(funcao.documentacao, ''));
        construtor.declarar(funcao.nome, `funcao ${formato}`);
    }
    return construtor.construir();
}

function gerarDocumentoClasses(): DocumentoNativo {
    const construtor = new ConstrutorDocumento();
    construtor.adicionar(...cabecalho, '// Classes nativas de Delégua, definidas pelo interpretador.');
    for (const classe of obterClassesNativas()) {
        construtor.adicionar('', ...comentarioDocumentacao(classe.descricao, ''));
        construtor.declarar(classe.nome, `classe ${classe.nome} {`);
        for (const propriedade of classe.propriedades) {
            construtor.declarar(`${classe.nome}.${propriedade.nome}`, `    ${propriedade.assinatura}`);
        }
        for (const metodo of classe.metodos) {
            construtor.declarar(`${classe.nome}.${metodo.nome}`, `    ${metodo.assinatura}`);
        }
        construtor.adicionar('}');
    }
    return construtor.construir();
}

function obterDocumento(categoria: CategoriaNativa): DocumentoNativo {
    let documento = documentos.get(categoria);
    if (!documento) {
        switch (categoria) {
            case 'funcoes':
                documento = gerarDocumentoFuncoes();
                break;
            case 'classes':
                documento = gerarDocumentoClasses();
                break;
            default:
                documento = gerarDocumentoPrimitivas(categoria);
        }
        documentos.set(categoria, documento);
    }
    return documento;
}

export function uriDocumentoNativo(categoria: CategoriaNativa): vscode.Uri {
    return vscode.Uri.parse(`${ESQUEMA_DOCUMENTO_NATIVO}:/${nomesArquivos[categoria]}`);
}

function categoriaDaUri(uri: vscode.Uri): CategoriaNativa | undefined {
    const nomeArquivo = uri.path.replace(/^\//, '');
    return (Object.keys(nomesArquivos) as CategoriaNativa[]).find(
        (categoria) => nomesArquivos[categoria] === nomeArquivo
    );
}

/**
 * Localização de um elemento nativo.
 * @param categoria Onde procurar.
 * @param nome Nome do elemento; membros de classes nativas usam `Classe.membro`.
 */
export function localizarElementoNativo(categoria: CategoriaNativa, nome: string): vscode.Location | undefined {
    const documento = obterDocumento(categoria);
    const linha = documento.linhas.get(nome);
    if (linha === undefined) {
        return undefined;
    }
    const nomeSimples = nome.includes('.') ? nome.split('.').pop()! : nome;
    const linhaTexto = documento.texto.split('\n')[linha] || '';
    const coluna = Math.max(0, linhaTexto.indexOf(nomeSimples));
    return new vscode.Location(
        uriDocumentoNativo(categoria),
        new vscode.Range(linha, coluna, linha, coluna + nomeSimples.length)
    );
}

/** Provedor do conteúdo dos documentos de elementos nativos. */
export class ProvedorDocumentoNativo implements vscode.TextDocumentContentProvider {
    provideTextDocumentContent(uri: vscode.Uri): string {
        const categoria = categoriaDaUri(uri);
        return categoria ? obterDocumento(categoria).texto : '';
    }
}
