import { Classe, Const, FuncaoDeclaracao, Var } from '@designliquido/delegua/declaracoes';
import { Chamada } from '@designliquido/delegua/construtos';

/**
 * Resolução de tipos de nomes no código de um documento já analisado, considerando
 * o escopo da posição: variáveis locais e parâmetros da função (ou método) em que a
 * posição está, propriedades da classe, e por fim variáveis do escopo global.
 */

export type CategoriaPrimitiva = 'texto' | 'vetor' | 'numero' | 'dicionario';

export interface EscopoPosicao {
    classe?: Classe;
    funcao?: FuncaoDeclaracao;
}

function linhaDeclaracao(declaracao: any): number {
    return Number(declaracao?.simbolo?.linha ?? declaracao?.linha ?? 0);
}

/** `função<texto>` → `texto`. */
export function desembrulharTipoFuncao(tipo: string): string {
    const correspondencia = tipo?.match(/^função<(.+)>$/);
    return correspondencia ? correspondencia[1] : tipo;
}

/** Categoria das primitivas (métodos nativos) de um tipo, se houver. */
export function categoriaPrimitivaDoTipo(tipo: string | undefined): CategoriaPrimitiva | undefined {
    if (!tipo) {
        return undefined;
    }
    if (tipo.endsWith('[]') || tipo === 'vetor') {
        return 'vetor';
    }
    switch (tipo) {
        case 'texto':
            return 'texto';
        case 'número':
        case 'numero':
        case 'inteiro':
        case 'real':
            return 'numero';
        case 'dicionário':
        case 'dicionario':
            return 'dicionario';
        default:
            return undefined;
    }
}

/**
 * Localiza a classe e a função (ou método) em que a linha está, entre as
 * declarações de primeiro nível do documento.
 * @param declaracoes Declarações do documento (sem as pré-carregadas).
 * @param linha Linha, começando em 1.
 */
export function encontrarEscopo(declaracoes: any[], linha: number): EscopoPosicao {
    let declaracaoQueContem: any;
    for (const declaracao of declaracoes) {
        const inicio = linhaDeclaracao(declaracao);
        if (inicio > 0 && inicio <= linha && (!declaracaoQueContem || inicio >= linhaDeclaracao(declaracaoQueContem))) {
            declaracaoQueContem = declaracao;
        }
    }

    if (declaracaoQueContem instanceof FuncaoDeclaracao) {
        return { funcao: declaracaoQueContem };
    }
    if (declaracaoQueContem instanceof Classe) {
        let metodo: FuncaoDeclaracao | undefined;
        for (const candidato of declaracaoQueContem.metodos || []) {
            const inicio = linhaDeclaracao(candidato);
            if (inicio <= linha && (!metodo || inicio >= linhaDeclaracao(metodo))) {
                metodo = candidato;
            }
        }
        return { classe: declaracaoQueContem, funcao: metodo };
    }
    return {};
}

/**
 * Percorre a árvore de um corpo de função e visita as declarações de variáveis e
 * constantes do mesmo arquivo.
 */
function percorrerDeclaracoesVariaveis(
    no: any,
    hashArquivo: number | undefined,
    visitar: (declaracao: Var | Const) => void,
    visitados: Set<any> = new Set(),
    profundidade = 0
): void {
    if (!no || typeof no !== 'object' || visitados.has(no) || profundidade > 64) {
        return;
    }
    visitados.add(no);

    if (Array.isArray(no)) {
        for (const item of no) {
            percorrerDeclaracoesVariaveis(item, hashArquivo, visitar, visitados, profundidade + 1);
        }
        return;
    }

    if (no instanceof Var || no instanceof Const) {
        if (hashArquivo === undefined || no.hashArquivo === undefined || no.hashArquivo === hashArquivo) {
            visitar(no);
        }
    }

    // Declarações de classes e funções aninhadas têm escopo próprio.
    if (profundidade > 0 && (no instanceof Classe || no instanceof FuncaoDeclaracao)) {
        return;
    }

    for (const [chave, valor] of Object.entries(no)) {
        if (chave === 'simbolo' || chave === 'documentacao' || chave === 'decoradores') {
            continue;
        }
        if (valor && typeof valor === 'object') {
            percorrerDeclaracoesVariaveis(valor, hashArquivo, visitar, visitados, profundidade + 1);
        }
    }
}

function tipoDeVariavel(declaracao: Var | Const): string | undefined {
    const tipo = declaracao.tipo;
    if (!tipo) {
        return undefined;
    }
    return declaracao.inicializador instanceof Chamada ? desembrulharTipoFuncao(tipo) : tipo;
}

/**
 * Resolve o tipo de um nome na linha dada: variável local ou parâmetro da função
 * que contém a linha, `isto`, ou variável do escopo global.
 * @param declaracoes Declarações do documento (sem as pré-carregadas).
 * @param nome O nome a resolver.
 * @param linha Linha, começando em 1.
 */
export function resolverTipoNome(declaracoes: any[], nome: string, linha: number): string | undefined {
    if (nome === 'isto') {
        return encontrarEscopo(declaracoes, linha).classe?.simbolo?.lexema;
    }
    return encontrarDeclaracaoNome(declaracoes, nome, linha)?.tipo;
}

export interface DeclaracaoNome {
    /** Símbolo do nome na declaração (variável, constante ou parâmetro). */
    simbolo: any;
    tipo: string | undefined;
}

/**
 * Encontra a declaração visível de um nome na linha dada: variável local ou
 * parâmetro da função que contém a linha, ou variável do escopo global.
 * @param declaracoes Declarações do documento (sem as pré-carregadas).
 * @param nome O nome a procurar.
 * @param linha Linha, começando em 1.
 */
export function encontrarDeclaracaoNome(declaracoes: any[], nome: string, linha: number): DeclaracaoNome | undefined {
    const escopo = encontrarEscopo(declaracoes, linha);

    if (escopo.funcao) {
        let local: Var | Const | undefined;
        percorrerDeclaracoesVariaveis(escopo.funcao.funcao?.corpo, escopo.funcao.hashArquivo, (declaracao) => {
            const linhaVariavel = linhaDeclaracao(declaracao);
            if (declaracao.simbolo?.lexema === nome && linhaVariavel <= linha &&
                (!local || linhaVariavel >= linhaDeclaracao(local))) {
                local = declaracao;
            }
        });
        if (local) {
            return { simbolo: local.simbolo, tipo: tipoDeVariavel(local) };
        }

        const parametro = (escopo.funcao.funcao?.parametros || []).find((p: any) => p.nome?.lexema === nome);
        if (parametro) {
            return { simbolo: parametro.nome, tipo: parametro.tipoDado || 'qualquer' };
        }
    }

    for (const declaracao of declaracoes) {
        if ((declaracao instanceof Var || declaracao instanceof Const) && declaracao.simbolo?.lexema === nome) {
            return { simbolo: declaracao.simbolo, tipo: tipoDeVariavel(declaracao) };
        }
    }

    return undefined;
}

/**
 * Resolve o tipo do receptor de um acesso a membro (`receptor.membro`), a partir do
 * texto da linha antes do membro. Reconhece literais de texto, número e vetor,
 * `isto`, `super` e nomes resolvidos por `resolverTipoNome`.
 * @param textoAntesMembro Texto da linha até o início do nome do membro.
 * @param declaracoes Declarações do documento (sem as pré-carregadas).
 * @param linha Linha, começando em 1.
 */
export function resolverTipoReceptor(textoAntesMembro: string, declaracoes: any[], linha: number): string | undefined {
    const texto = textoAntesMembro.trimEnd();
    if (!texto.endsWith('.')) {
        return undefined;
    }
    const receptor = texto.slice(0, -1).trimEnd();

    if (/(["'])(?:(?!\1)[^\\]|\\.)*\1$/.test(receptor)) {
        return 'texto';
    }
    if (/(^|[=(,\s\[])\[[^\[\]]*\]$/.test(receptor)) {
        return 'vetor';
    }
    if (/(^|[^\wÀ-ÿ])\d+(\.\d+)?$/.test(receptor)) {
        return 'número';
    }

    const identificador = receptor.match(/([A-Za-zÀ-ÿ_][\wÀ-ÿ]*)$/)?.[1];
    if (!identificador) {
        return undefined;
    }
    // `a.b.c`: só o primeiro elemento da cadeia é resolvido.
    if (receptor.slice(0, receptor.length - identificador.length).trimEnd().endsWith('.')) {
        return undefined;
    }
    if (identificador === 'super') {
        return superClasseNaLinha(declaracoes, linha);
    }
    return resolverTipoNome(declaracoes, identificador, linha);
}

/** Nome da superclasse da classe que contém a linha, se houver. */
export function superClasseNaLinha(declaracoes: any[], linha: number): string | undefined {
    const { classe } = encontrarEscopo(declaracoes, linha);
    const superClasse: any = classe?.superClasses?.[0];
    return superClasse?.simbolo?.lexema ?? superClasse?.lexema;
}
