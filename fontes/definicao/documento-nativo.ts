import * as vscode from 'vscode';

import primitivasDicionario from '@designliquido/delegua/bibliotecas/primitivas-dicionario';
import primitivasNumero from '@designliquido/delegua/bibliotecas/primitivas-numero';
import primitivasTexto from '@designliquido/delegua/bibliotecas/primitivas-texto';
import primitivasVetor from '@designliquido/delegua/bibliotecas/primitivas-vetor';
import { PrimitivaInterface } from '@designliquido/delegua/interfaces';
import { COPIAS_DEFINICOES_MODULOS, ModuloBibliotecaInterface } from '@designliquido/delegua-lsp/definicoes-modulos/leitor';
import type { DefinicaoMembroModulo, DefinicaoModulo } from '@designliquido/delegua-lsp/definicoes-modulos/tipos';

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

// Módulos de bibliotecas (`importar("rede")`), descritos pelas definições publicadas por cada
// realização (`definicoes-modulos.json`): `delegua-nativo:/modulos/<realização>/<módulo>.delegua`.

/** Definições usadas pela análise, por caminho do documento, para gerar o conteúdo com elas. */
const bibliotecasRegistradas = new Map<string, ModuloBibliotecaInterface>();
const documentosBibliotecas = new Map<string, { definicao: DefinicaoModulo; documento: DocumentoNativo }>();

function caminhoDocumentoBiblioteca(realizacao: string, nome: string): string {
    return `modulos/${realizacao}/${nome}.delegua`;
}

function assinaturaMembro(nome: string, membro: DefinicaoMembroModulo): string {
    const argumentos = membro.argumentos
        .map((argumento) => `${argumento.nome}${argumento.obrigatorio === false ? '?' : ''}: ${argumento.tipo}`)
        .join(', ');
    return `${nome}(${argumentos}): ${membro.tipoRetorno}`;
}

function gerarDocumentoBiblioteca(biblioteca: ModuloBibliotecaInterface): DocumentoNativo {
    const { nome, realizacao, definicao } = biblioteca;
    const construtor = new ConstrutorDocumento();
    construtor.adicionar(
        `// Gerado a partir das definições publicadas pela realização \`${realizacao}\`. Somente leitura.`,
        '// O módulo é realizado fora de Delégua: este arquivo apenas descreve suas assinaturas.',
        ''
    );
    construtor.adicionar(...comentarioDocumentacao(definicao.documentacao, ''));
    construtor.declarar('', `// var ${nome} = importar("${nome}")`);
    for (const [nomeMembro, membro] of Object.entries(definicao.membros)) {
        construtor.adicionar('', ...comentarioDocumentacao(membro.documentacao, ''));
        construtor.declarar(
            nomeMembro,
            membro.ehValor ? `constante ${nomeMembro}: ${membro.tipoRetorno}` : `funcao ${assinaturaMembro(nomeMembro, membro)}`
        );
    }
    for (const [nomeClasse, classe] of Object.entries(definicao.classes ?? {})) {
        construtor.adicionar('', ...comentarioDocumentacao(classe.documentacao, ''));
        construtor.declarar(nomeClasse, `classe ${nomeClasse} {`);
        for (const [propriedade, dados] of Object.entries(classe.propriedades ?? {})) {
            construtor.adicionar(...comentarioDocumentacao(dados.documentacao, '    '));
            construtor.declarar(`${nomeClasse}.${propriedade}`, `    ${propriedade}: ${dados.tipo}`);
        }
        for (const [metodo, dados] of Object.entries(classe.metodos)) {
            construtor.adicionar(...comentarioDocumentacao(dados.documentacao, '    '));
            construtor.declarar(`${nomeClasse}.${metodo}`, `    ${assinaturaMembro(metodo, dados)}`);
        }
        construtor.adicionar('}');
    }
    return construtor.construir();
}

function obterDocumentoBiblioteca(biblioteca: ModuloBibliotecaInterface): DocumentoNativo {
    const caminho = caminhoDocumentoBiblioteca(biblioteca.realizacao, biblioteca.nome);
    const emCache = documentosBibliotecas.get(caminho);
    if (emCache && emCache.definicao === biblioteca.definicao) {
        return emCache.documento;
    }
    const documento = gerarDocumentoBiblioteca(biblioteca);
    documentosBibliotecas.set(caminho, { definicao: biblioteca.definicao, documento });
    return documento;
}

/** Biblioteca de um documento `delegua-nativo:/modulos/<realização>/<módulo>.delegua`. */
function bibliotecaDaUri(uri: vscode.Uri): ModuloBibliotecaInterface | undefined {
    const caminho = uri.path.replace(/^\//, '');
    const registrada = bibliotecasRegistradas.get(caminho);
    if (registrada) {
        return registrada;
    }
    const correspondencia = caminho.match(/^modulos\/([a-z]+)\/([^/]+)\.delegua$/);
    const definicao = correspondencia && COPIAS_DEFINICOES_MODULOS[correspondencia[1]]?.modulos[correspondencia[2]];
    return definicao ? { realizacao: correspondencia![1], nome: correspondencia![2], definicao } : undefined;
}

export function uriDocumentoBiblioteca(realizacao: string, nome: string): vscode.Uri {
    return vscode.Uri.parse(`${ESQUEMA_DOCUMENTO_NATIVO}:/${caminhoDocumentoBiblioteca(realizacao, nome)}`);
}

/**
 * Localização de um membro de biblioteca (`rede.codificarComponenteUrl`) no documento gerado
 * a partir das definições usadas pela análise.
 * @param nome Membro ou classe; métodos de classes usam `Classe.metodo`.
 */
export function localizarMembroBibliotecaNativo(
    biblioteca: ModuloBibliotecaInterface,
    nome: string
): vscode.Location | undefined {
    bibliotecasRegistradas.set(caminhoDocumentoBiblioteca(biblioteca.realizacao, biblioteca.nome), biblioteca);
    const documento = obterDocumentoBiblioteca(biblioteca);
    const linha = documento.linhas.get(nome);
    if (linha === undefined) {
        return undefined;
    }
    const nomeSimples = nome.includes('.') ? nome.split('.').pop()! : nome;
    const linhaTexto = documento.texto.split('\n')[linha] || '';
    const coluna = Math.max(0, linhaTexto.indexOf(nomeSimples));
    return new vscode.Location(
        uriDocumentoBiblioteca(biblioteca.realizacao, biblioteca.nome),
        new vscode.Range(linha, coluna, linha, coluna + nomeSimples.length)
    );
}

/** Provedor do conteúdo dos documentos de elementos nativos e de módulos de bibliotecas. */
export class ProvedorDocumentoNativo implements vscode.TextDocumentContentProvider {
    provideTextDocumentContent(uri: vscode.Uri): string {
        const categoria = categoriaDaUri(uri);
        if (categoria) {
            return obterDocumento(categoria).texto;
        }
        const biblioteca = bibliotecaDaUri(uri);
        return biblioteca ? obterDocumentoBiblioteca(biblioteca).texto : '';
    }
}
