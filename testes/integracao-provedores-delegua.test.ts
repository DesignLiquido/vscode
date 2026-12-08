// @ts-nocheck - Mock do VSCode simplificado
import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/**
 * Integração dos provedores de Delégua (documentação, definição e dicas de
 * inserção) com a análise real: núcleo de Delégua, pipeline do LSP e caches
 * reais. Apenas a API do VSCode é simulada, com leitura de arquivos pelo Node.
 * As URIs seguem o formato do VSCode no Windows (`file:///d%3A/...`).
 */
jest.mock('vscode', () => {
    const fsNode = require('fs');
    const pathNode = require('path');
    const normalizar = (caminho: string) => caminho.split(String.fromCharCode(92)).join('/');

    class Uri {
        fsPath: string;
        path: string;
        scheme: string;
        constructor(caminho: string, esquema = 'file') {
            this.scheme = esquema;
            this.fsPath = esquema === 'file' ? pathNode.resolve(caminho) : caminho;
            this.path = esquema === 'file' ? '/' + normalizar(this.fsPath).replace(/^\//, '') : caminho;
        }
        static file(caminho: string) { return new Uri(caminho); }
        static parse(texto: string) {
            const esquema = texto.match(/^([a-z-]+):/)?.[1] ?? 'file';
            if (esquema !== 'file') {
                return new Uri(texto.slice(esquema.length + 1), esquema);
            }
            // `file:///tmp/x` → `/tmp/x`; `file:///C:/x` → `C:/x`.
            return new Uri(decodeURIComponent(texto.replace(/^file:\/\//, '').replace(/^\/(?=[A-Za-z]:)/, '')));
        }
        static joinPath(base: Uri, ...partes: string[]) { return new Uri(pathNode.join(base.fsPath, ...partes)); }
        with(mudancas: { path?: string }) {
            return mudancas?.path ? new Uri(mudancas.path.replace(/^\/([a-zA-Z]:)/, '$1')) : this;
        }
        toString() {
            if (this.scheme !== 'file') {
                return `${this.scheme}:${this.path}`;
            }
            const caminho = normalizar(this.fsPath).replace(/^\//, '')
                .replace(/^([A-Za-z]):/, (_: string, letra: string) => `${letra.toLowerCase()}%3A`);
            return 'file:///' + caminho;
        }
    }

    class Position { constructor(public line: number, public character: number) {} }
    class Range {
        start: any;
        end: any;
        constructor(a: any, b: any, c?: any, d?: any) {
            if (typeof a === 'number') {
                this.start = new Position(a, b);
                this.end = new Position(c, d);
            } else {
                this.start = a;
                this.end = b;
            }
        }
    }
    class MarkdownString {
        value = '';
        constructor(valor?: string) { this.value = valor || ''; }
        appendCodeblock(codigo: string) { this.value += '\n```\n' + codigo + '\n```\n'; return this; }
        appendMarkdown(texto: string) { this.value += texto; return this; }
        appendText(texto: string) { this.value += texto; return this; }
    }

    return {
        Uri,
        Position,
        Range,
        MarkdownString,
        Hover: class Hover { constructor(public contents: any) {} },
        Location: class Location { constructor(public uri: any, public range: any) {} },
        InlayHint: class InlayHint {
            paddingLeft?: boolean;
            constructor(public position: any, public label: any, public kind: any) {}
        },
        InlayHintKind: { Type: 1, Parameter: 2 },
        CompletionItem: class CompletionItem {
            detail?: string;
            constructor(public label: string, public kind?: number) {}
        },
        SnippetString: class SnippetString { constructor(public value: string) {} },
        Diagnostic: class Diagnostic { constructor(public range: any, public message: string, public severity: number) {} },
        DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
        DiagnosticTag: { Unnecessary: 1, Deprecated: 2 },
        FileType: { File: 1, Directory: 2 },
        workspace: {
            workspaceFolders: [],
            textDocuments: [],
            getWorkspaceFolder: () => undefined,
            // Configuração lida de `globalThis.configuracaoVscode`, por chave completa.
            getConfiguration: (secao: string) => ({
                get: (chave: string) => (globalThis as any).configuracaoVscode?.[`${secao}.${chave}`],
            }),
            fs: {
                readFile: async (uri: Uri) => fsNode.readFileSync(uri.fsPath),
                stat: async (uri: Uri) => ({ type: fsNode.statSync(uri.fsPath).isDirectory() ? 2 : 1 }),
                readDirectory: async (uri: Uri) =>
                    fsNode.readdirSync(uri.fsPath, { withFileTypes: true }).map((e: any) => [e.name, e.isDirectory() ? 2 : 1]),
            },
        },
    };
}, { virtual: true });

// Os provedores devem ler os mesmos caches que a análise preenche.
jest.unmock('@designliquido/delegua-lsp');
jest.unmock('@designliquido/delegua-lsp/analise/cache-analise');
jest.unmock('@designliquido/delegua-lsp/analise/cache-definicoes');

import * as vscode from 'vscode';
import { expirarResultado } from '@designliquido/delegua-lsp/analise/cache-analise';
import { executarAnalises } from '../fontes/analise-codigo';
import { registrarAnalisadorSobDemanda } from '../fontes/analise-codigo/garantia-analise';
import { DeleguaProvedorDocumentacaoEmEditor } from '../fontes/documentacao-em-editor/delegua-provedor-documentacao-em-editor';
import { DeleguaProvedorDefinicao } from '../fontes/definicao/delegua-provedor-definicao';
import { ProvedorDocumentoNativo } from '../fontes/definicao/documento-nativo';
import { DeleguaProvedorDicasInsercao } from '../fontes/dicas-insercao/delegua';
import { DeleguaProvedorCompletude } from '../fontes/completude/delegua-provedor-completude';

const semProjetoLiquido = async () => undefined;
const colecaoDiagnosticos: any = { set: () => undefined };

let diretorio: string;
let documento: any;
let linhas: string[];

function escrever(nome: string, conteudo: string[]): string {
    const caminho = path.join(diretorio, nome);
    fs.mkdirSync(path.dirname(caminho), { recursive: true });
    fs.writeFileSync(caminho, conteudo.join('\n'));
    return caminho;
}

function criarDocumento(caminho: string): any {
    const texto = fs.readFileSync(caminho, 'utf8');
    const linhasDocumento = texto.split('\n');
    return {
        uri: vscode.Uri.file(caminho),
        fileName: caminho,
        languageId: 'delegua',
        version: 1,
        getText: (intervalo?: any) => intervalo
            ? linhasDocumento[intervalo.start.line].substring(intervalo.start.character, intervalo.end.character)
            : texto,
        lineCount: linhasDocumento.length,
        offsetAt: (posicao: any) =>
            linhasDocumento.slice(0, posicao.line).reduce((soma, linha) => soma + linha.length + 1, 0) + posicao.character,
        lineAt: (linha: any) => ({ text: linhasDocumento[typeof linha === 'number' ? linha : linha.line] ?? '' }),
        getWordRangeAtPosition: (posicao: any) => {
            const linha = linhasDocumento[posicao.line];
            const regex = /[\wÀ-ÿ]+/g;
            let correspondencia: RegExpExecArray | null;
            while ((correspondencia = regex.exec(linha))) {
                const fim = correspondencia.index + correspondencia[0].length;
                if (correspondencia.index <= posicao.character && posicao.character <= fim) {
                    return new vscode.Range(posicao.line, correspondencia.index, posicao.line, fim);
                }
            }
            return undefined;
        },
    };
}

/** Posição (a partir de 0) dentro da palavra na linha (a partir de 1). */
function posicao(linha: number, palavra: string): any {
    const coluna = linhas[linha - 1].indexOf(palavra);
    if (coluna < 0) {
        throw new Error(`'${palavra}' não está na linha ${linha}`);
    }
    return new vscode.Position(linha - 1, coluna + 1);
}

async function hover(linha: number, palavra: string): Promise<string | undefined> {
    const resultado = await new DeleguaProvedorDocumentacaoEmEditor().provideHover(documento, posicao(linha, palavra), {} as any);
    return resultado?.contents?.value;
}

async function definicao(linha: number, palavra: string): Promise<any> {
    return await new DeleguaProvedorDefinicao().provideDefinition(documento, posicao(linha, palavra), {} as any);
}

describe('integração dos provedores de Delégua com a análise real', () => {
    beforeAll(async () => {
        diretorio = fs.mkdtempSync(path.join(os.tmpdir(), 'delegua-provedores-'));
        escrever('modulo.delegua', [
            'classe ErroModulo herda Excecao {',
            '    construtor(mensagem: texto) {',
            '        super.construtor(mensagem)',
            '    }',
            '}',
            '',
            'funcao dobro(x: inteiro): inteiro {',
            '    retorna x * 2',
            '}',
        ]);
        const caminho = escrever('principal.delegua', [
            'importar { ErroModulo, dobro } de "./modulo"',          // 1
            '',                                                       // 2
            'classe ErroPrincipal herda Excecao {',                   // 3
            '    construtor(mensagem: texto) {',                      // 4
            '        super.construtor(mensagem)',                     // 5
            '    }',                                                  // 6
            '}',                                                      // 7
            '',                                                       // 8
            'funcao largura(valor: texto): inteiro {',                // 9
            '    var rede = importar("rede")',                        // 10
            '    var codificado: texto = valor',                      // 11
            '    var i = 0',                                          // 12
            '    se nao "89AB".inclui(codificado) {',                 // 13
            '        i = i + 1',                                      // 14
            '    }',                                                  // 15
            '    retorna codificado.tamanho() + i',                   // 16
            '}',                                                      // 17
            '',                                                       // 18
            'funcao ehValida(tag: texto) {',                          // 19
            '    var resto = tag',                                    // 20
            '    resto = resto.subtexto(1, resto.tamanho())',         // 21
            '    retorna resto.tamanho() > 0',                        // 22
            '}',                                                      // 23
            '',                                                       // 24
            'escreva(dobro(2))',                                      // 25
            'falhar ErroModulo("teste")',                             // 26
        ]);
        documento = criarDocumento(caminho);
        linhas = documento.getText().split('\n');
        registrarAnalisadorSobDemanda((doc) => executarAnalises(doc, colecaoDiagnosticos, semProjetoLiquido));
        await executarAnalises(documento, colecaoDiagnosticos, semProjetoLiquido);
    }, 60000);

    afterAll(() => {
        registrarAnalisadorSobDemanda(undefined);
        fs.rmSync(diretorio, { recursive: true, force: true });
    });

    describe('elementos importados', () => {
        it('documenta e localiza função importada', async () => {
            expect(await hover(1, 'dobro')).toContain('dobro(x: inteiro): inteiro');
            const local = await definicao(1, 'dobro');
            expect(local.uri.fsPath.toLowerCase()).toBe(path.join(diretorio, 'modulo.delegua').toLowerCase());
            expect(local.range.start).toEqual({ line: 6, character: 7 });
        });

        it('documenta e localiza classe importada', async () => {
            expect(await hover(1, 'ErroModulo')).toContain('(classe) ErroModulo herda Excecao');
            const local = await definicao(1, 'ErroModulo');
            expect(local.uri.fsPath.toLowerCase()).toBe(path.join(diretorio, 'modulo.delegua').toLowerCase());
            expect(local.range.start).toEqual({ line: 0, character: 7 });
        });
    });

    describe('classes nativas e super', () => {
        it('documenta e localiza Excecao', async () => {
            const documentacao = await hover(3, 'Excecao');
            expect(documentacao).toContain('(classe nativa) Excecao');
            expect(documentacao).toContain('construtor(mensagem: qualquer)');
            const local = await definicao(3, 'Excecao');
            expect(local.uri.toString()).toBe('delegua-nativo:/classes.delegua');
        });

        it('documenta super com a superclasse atual', async () => {
            expect(await hover(5, 'super')).toContain('super: Excecao');
        });

        it('documenta e localiza o construtor da superclasse em super.construtor', async () => {
            expect(await hover(5, 'construtor')).toContain('(Excecao) construtor(mensagem: qualquer)');
            const local = await definicao(5, 'construtor');
            const conteudo = new ProvedorDocumentoNativo().provideTextDocumentContent(local.uri);
            expect(conteudo.split('\n')[local.range.start.line]).toContain('construtor(mensagem: qualquer)');
        });
    });

    describe('métodos nativos', () => {
        it('documenta e localiza método de variável local', async () => {
            expect(await hover(21, 'subtexto')).toContain('texto.subtexto');
            const local = await definicao(21, 'subtexto');
            expect(local.uri.toString()).toBe('delegua-nativo:/texto.delegua');
            const conteudo = new ProvedorDocumentoNativo().provideTextDocumentContent(local.uri);
            expect(conteudo.split('\n')[local.range.start.line]).toContain('subtexto(inicio: inteiro, fim: inteiro): texto');
        });

        it('documenta método de variável com tipo explícito e de literal de texto', async () => {
            expect(await hover(16, 'tamanho')).toContain('texto.tamanho');
            expect(await hover(13, 'inclui')).toContain('texto.inclui');
        });

        it('documenta função nativa importar', async () => {
            expect(await hover(10, 'importar')).toContain('importar(caminho: texto): módulo');
        });
    });

    describe('variáveis locais', () => {
        it('documenta e localiza variável local', async () => {
            expect(await hover(22, 'resto')).toContain('resto: texto');
            const local = await definicao(22, 'resto');
            expect(local.range.start).toEqual({ line: 19, character: 8 });
        });
    });

    describe('dicas de inserção', () => {
        it('mostra só tipos inferidos, logo após o nome, na linha correta', async () => {
            const dicas = await new DeleguaProvedorDicasInsercao().provideInlayHints(documento, null as any, {} as any);
            expect(dicas.map((d: any) => `${d.position.line + 1}:${d.position.character} ${d.label}`)).toEqual([
                '10:12 : módulo',
                '12:9 : número',
                '19:27 → lógico',
                '20:13 : texto',
            ]);
        });
    });

    it('analisa de novo quando o resultado expirou da cache', async () => {
        expirarResultado(documento.uri.toString());
        expect(await hover(1, 'dobro')).toContain('dobro(x: inteiro): inteiro');
    });
});

describe('membros de módulos de pacotes', () => {
    /** Pacote `formato` instalado para uma realização. */
    function instalarFormato(realizacao: string) {
        escrever(`pacotes/${realizacao}/formato/pacoteca.jsonc`, [
            `{ "nome": "formato", "realizacoes": ["${realizacao}"], "pontoDeEntrada": "formato.delegua" }`,
        ]);
        escrever(`pacotes/${realizacao}/formato/formato.delegua`, [
            '/**',
            ' * Envolve o texto em colchetes.',
            ' */',
            `funcao entreColchetes_${realizacao}(t: texto): texto {`,
            '    retorna "[" + t + "]"',
            '}',
            '',
            'funcao entreColchetes(t: texto): texto {',
            '    retorna "[" + t + "]"',
            '}',
            '',
            'classe Moldura {',
            '    largura: inteiro',
            '}',
        ]);
    }

    beforeAll(async () => {
        diretorio = fs.mkdtempSync(path.join(os.tmpdir(), 'delegua-pacotes-'));
        instalarFormato('node');
        instalarFormato('llvm');
        const caminho = escrever('principal.delegua', [
            'importar tudo como f de "formato"',                     // 1
            'var m = importar("formato")',                           // 2
            'escreva(f.entreColchetes("a"))',                        // 3
            'escreva(m.entreColchetes_llvm("b"))',                   // 4
            'var j = importar("json")',                              // 5
            'm.',                                                    // 6
        ]);
        documento = criarDocumento(caminho);
        linhas = documento.getText().split('\n');
        registrarAnalisadorSobDemanda((doc) => executarAnalises(doc, colecaoDiagnosticos, semProjetoLiquido));
        await executarAnalises(documento, colecaoDiagnosticos, semProjetoLiquido);
    }, 60000);

    afterAll(() => {
        registrarAnalisadorSobDemanda(undefined);
        fs.rmSync(diretorio, { recursive: true, force: true });
    });

    const arquivoLlvm = () => path.join(diretorio, 'pacotes', 'llvm', 'formato', 'formato.delegua').toLowerCase();

    it('documenta membros de `tudo como` e de `importar(...)`, preferindo llvm', async () => {
        expect(await hover(3, 'entreColchetes')).toContain('entreColchetes(t: texto): texto');
        expect(await hover(4, 'entreColchetes_llvm')).toContain('Envolve o texto em colchetes.');
    });

    it('localiza membros no arquivo do pacote', async () => {
        const local = await definicao(4, 'entreColchetes_llvm');
        expect(local.uri.fsPath.toLowerCase()).toBe(arquivoLlvm());
        expect(local.range.start).toEqual({ line: 3, character: 7 });
        expect(local.range.end).toEqual({ line: 3, character: 26 });
    });

    it('completa os membros do módulo após o ponto', () => {
        const itens = new DeleguaProvedorCompletude().provideCompletionItems(documento, new vscode.Position(5, 2), {} as any);
        expect(itens.map((i: any) => i.label).sort()).toEqual(['Moldura', 'entreColchetes', 'entreColchetes_llvm']);
    });

    it('tipa importar de pacote como módulo e mantém bibliotecas', async () => {
        const dicas = await new DeleguaProvedorDicasInsercao().provideInlayHints(documento, null as any, {} as any);
        expect(dicas.map((d: any) => `${d.position.line + 1}:${d.position.character} ${d.label}`)).toEqual([
            '2:5 : módulo',
            '5:5 : módulo',
        ]);
    });
});

describe('membros de bibliotecas com definições publicadas', () => {
    beforeAll(async () => {
        diretorio = fs.mkdtempSync(path.join(os.tmpdir(), 'delegua-bibliotecas-'));
        const caminho = escrever('principal.delegua', [
            'var rede = importar("rede")',                           // 1
            'var codificado = rede.codificarComponenteUrl("a b")',   // 2
            'importar tudo como p de "processo"',                    // 3
            'var so = p.sistemaOperacional()',                       // 4
            'escreva(codificado, so)',                               // 5
            'rede.',                                                 // 6
        ]);
        documento = criarDocumento(caminho);
        linhas = documento.getText().split('\n');
        registrarAnalisadorSobDemanda((doc) => executarAnalises(doc, colecaoDiagnosticos, semProjetoLiquido));
        await executarAnalises(documento, colecaoDiagnosticos, semProjetoLiquido);
    }, 60000);

    afterAll(() => {
        registrarAnalisadorSobDemanda(undefined);
        fs.rmSync(diretorio, { recursive: true, force: true });
    });

    it('documenta membros e o nome local, com a realização de maior precedência', async () => {
        const membro = await hover(2, 'codificarComponenteUrl');
        expect(membro).toContain('(rede) codificarComponenteUrl(texto: texto): texto');
        expect(membro).toContain('componente de URL');
        expect(await hover(4, 'sistemaOperacional')).toContain('(processo) sistemaOperacional(): texto');
        expect(await hover(1, 'rede')).toContain('(módulo) rede: rede (realização llvm)');
    });

    it('localiza membros no documento gerado a partir das definições', async () => {
        const local = await definicao(2, 'codificarComponenteUrl');
        expect(local.uri.scheme).toBe('delegua-nativo');
        expect(local.uri.path).toBe('/modulos/llvm/rede.delegua');
        const conteudo = new ProvedorDocumentoNativo().provideTextDocumentContent(local.uri);
        const linha = conteudo.split('\n')[local.range.start.line];
        expect(linha).toContain('funcao codificarComponenteUrl(texto: texto): texto');
        expect(linha.substring(local.range.start.character, local.range.end.character)).toBe('codificarComponenteUrl');
    });

    it('completa os membros após o ponto', () => {
        const itens = new DeleguaProvedorCompletude().provideCompletionItems(documento, new vscode.Position(5, 5), {} as any);
        const codificar = itens.find((i: any) => i.label === 'codificarComponenteUrl');
        expect(codificar?.detail).toBe('codificarComponenteUrl(texto: texto): texto');
    });

    it('tipa as chamadas pelos tipos publicados', async () => {
        const dicas = await new DeleguaProvedorDicasInsercao().provideInlayHints(documento, null as any, {} as any);
        expect(dicas.map((d: any) => `${d.position.line + 1}:${d.position.character} ${d.label}`)).toEqual([
            '1:8 : módulo',
            '2:14 : texto',
            '4:6 : texto',
        ]);
    });
});

describe('origem nativa de classes estrangeiras', () => {
    beforeAll(async () => {
        diretorio = fs.mkdtempSync(path.join(os.tmpdir(), 'delegua-estrangeiras-'));
        escrever('pacotes/llvm/saudacao/pacoteca.jsonc', [
            '{ "nome": "saudacao", "realizacoes": ["llvm"], "pontoDeEntrada": "saudacao.delegua" }',
        ]);
        escrever('pacotes/llvm/saudacao/saudacao.delegua', [
            '/** Funções da biblioteca de saudações. */',
            '@definicao(biblioteca="nativo", prefixo="saudacao_nativo_")',
            'classe estrangeira Nativo {',
            '    /** Dobra o número. */',
            '    dobro(x: inteiro): inteiro',
            '    @definicao(simbolo="saudacao_triplo")',
            '    triplo(x: inteiro): inteiro',
            '}',
        ]);
        const caminho = escrever('principal.delegua', [
            'importar { Nativo } de "saudacao"',                     // 1
            'importar tudo como s de "saudacao"',                    // 2
            'escreva(Nativo.dobro(2))',                              // 3
            'escreva(s.Nativo.triplo(2))',                           // 4
        ]);
        documento = criarDocumento(caminho);
        linhas = documento.getText().split('\n');
        registrarAnalisadorSobDemanda((doc) => executarAnalises(doc, colecaoDiagnosticos, semProjetoLiquido));
        await executarAnalises(documento, colecaoDiagnosticos, semProjetoLiquido);
    }, 60000);

    afterAll(() => {
        registrarAnalisadorSobDemanda(undefined);
        fs.rmSync(diretorio, { recursive: true, force: true });
    });

    it('mostra o símbolo C e a biblioteca de métodos', async () => {
        const dobro = await hover(3, 'dobro');
        expect(dobro).toContain('(Nativo) dobro(x: inteiro): inteiro');
        expect(dobro).toContain('Dobra o número.');
        expect(dobro).toContain('Função nativa `saudacao_nativo_dobro`, da biblioteca `nativo`.');
        expect(await hover(4, 'triplo')).toContain('Função nativa `saudacao_triplo`, da biblioteca `nativo`.');
    });

    it('mostra biblioteca e prefixo na classe estrangeira', async () => {
        const classe = await hover(3, 'Nativo');
        expect(classe).toContain('(classe estrangeira) Nativo');
        expect(classe).toContain('Classe estrangeira da biblioteca nativa `nativo`, com prefixo `saudacao_nativo_`.');
    });
});

describe('definições de módulos configuradas no editor', () => {
    beforeAll(async () => {
        diretorio = fs.mkdtempSync(path.join(os.tmpdir(), 'delegua-definicoes-configuradas-'));
        const arquivoDefinicoes = escrever('defs/llvm.json', [
            JSON.stringify({
                versaoFormato: 1,
                realizacao: 'llvm',
                modulos: {
                    rede: {
                        documentacao: 'Rede configurada.',
                        membros: {
                            pingar: { argumentos: [{ nome: 'hospedeiro', tipo: 'texto' }], tipoRetorno: 'lógico', documentacao: 'Verifica se o hospedeiro responde.' },
                        },
                    },
                },
            }),
        ]);
        (globalThis as any).configuracaoVscode = { 'delegua.definicoesModulos.caminhos': { llvm: arquivoDefinicoes } };
        const caminho = escrever('principal.delegua', [
            'var rede = importar("rede")',                           // 1
            'var ok = rede.pingar("exemplo.com")',                   // 2
        ]);
        documento = criarDocumento(caminho);
        linhas = documento.getText().split('\n');
        registrarAnalisadorSobDemanda((doc) => executarAnalises(doc, colecaoDiagnosticos, semProjetoLiquido));
        await executarAnalises(documento, colecaoDiagnosticos, semProjetoLiquido);
    }, 60000);

    afterAll(() => {
        delete (globalThis as any).configuracaoVscode;
        registrarAnalisadorSobDemanda(undefined);
        fs.rmSync(diretorio, { recursive: true, force: true });
    });

    it('usa o arquivo configurado em vez das definições que acompanham a extensão', async () => {
        const membro = await hover(2, 'pingar');
        expect(membro).toContain('(rede) pingar(hospedeiro: texto): lógico');
        expect(membro).toContain('Verifica se o hospedeiro responde.');
        expect(await hover(1, 'rede')).toContain('Rede configurada.');
        const dicas = await new DeleguaProvedorDicasInsercao().provideInlayHints(documento, null as any, {} as any);
        expect(dicas.map((d: any) => `${d.position.line + 1}:${d.position.character} ${d.label}`)).toContain('2:6 : lógico');
    });
});
