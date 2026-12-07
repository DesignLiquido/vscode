import { AcessoMetodo, Chamada } from "@designliquido/delegua";
import { InformacaoElementoSintatico } from "@designliquido/delegua/informacao-elemento-sintatico";
import { FuncaoPadrao } from "@designliquido/delegua/interpretador/estruturas";

import { carregarBibliotecaDelegua, verificarModulosDelegua } from "../mecanismo-importacao-bibliotecas";
import { ClasseDeModulo } from "../interpretador/estruturas";

/**
 * Avaliador sintático que recebe os tipos de bibliotecas Delégua instaladas
 * (por exemplo, `importar("json")`).
 */
export interface AlvoTipagemBibliotecasInterface {
    primitivasConhecidas: { [nome: string]: any };
    tiposDefinidosPorBibliotecas: { [nomeTipo: string]: ClasseDeModulo };
}

export function componenteDeFuncaoPadrao(dadosComponente: FuncaoPadrao, nomeComponente: string): InformacaoElementoSintatico {
    const componente = new InformacaoElementoSintatico(
        nomeComponente,
        dadosComponente.tipoRetorno || 'qualquer',
        true,
        []
    );

    for (const argumento of dadosComponente.argumentos || []) {
        componente.subElementos.push(new InformacaoElementoSintatico(argumento.nome, argumento.tipo) as any);
    }

    return componente;
}

export function componenteDeClasse(
    alvo: AlvoTipagemBibliotecasInterface,
    nomeModulo: string,
    nome: string,
    classe: any
): InformacaoElementoSintatico {
    const componente = new InformacaoElementoSintatico(nome, 'classe', false, []);

    for (const [nomeMetodo, dadosMetodo] of Object.entries(classe.metodos || {})) {
        if (dadosMetodo instanceof FuncaoPadrao) {
            componente.subElementos.push(componenteDeFuncaoPadrao(dadosMetodo, nomeMetodo) as any);
        } else if (dadosMetodo instanceof ClasseDeModulo) {
            // Método que retorna/é uma classe de módulo: recursão.
            const derivado = componenteDeClasse(alvo, nomeModulo, nomeMetodo, dadosMetodo);
            alvo.primitivasConhecidas[nomeModulo][nomeMetodo] = derivado;
            componente.subElementos.push(derivado as any);
        } else {
            const tipoMetodo = (dadosMetodo && (dadosMetodo as any).tipoRetorno) || 'qualquer';
            componente.subElementos.push(new InformacaoElementoSintatico(nomeMetodo, tipoMetodo, true, []) as any);
        }
    }

    for (const [nomePropriedade, dadosPropriedade] of Object.entries(classe.propriedades || {})) {
        if (dadosPropriedade instanceof ClasseDeModulo) {
            const aninhada = componenteDeClasse(alvo, nomeModulo, nomePropriedade, dadosPropriedade);
            // Registra a classe interna também nas primitivas do módulo.
            alvo.primitivasConhecidas[nomeModulo][nomePropriedade] = aninhada;
            componente.subElementos.push(aninhada as any);
        } else {
            const tipoPropriedade = (dadosPropriedade && (dadosPropriedade as any).tipo) ||
                (typeof dadosPropriedade === 'string' ? dadosPropriedade : 'qualquer');
            componente.subElementos.push(new InformacaoElementoSintatico(nomePropriedade, tipoPropriedade, false, []) as any);
        }
    }

    return componente;
}

/**
 * Registra em `alvo.primitivasConhecidas[nomeModulo]` os componentes de uma
 * biblioteca Delégua instalada, para tipar chamadas como `json.analisar(...)`.
 * Bibliotecas reconhecidas mas não carregáveis neste ambiente seguem sem
 * tipagem, em vez de abortar a análise.
 * @returns Se a biblioteca foi registrada.
 */
export function registrarBibliotecaDelegua(alvo: AlvoTipagemBibliotecasInterface, nomeModulo: string): boolean {
    const bibliotecaResolvida = verificarModulosDelegua(nomeModulo);
    if (!bibliotecaResolvida) {
        return false;
    }

    try {
        const moduloResolvido = carregarBibliotecaDelegua(bibliotecaResolvida as string);
        alvo.primitivasConhecidas[nomeModulo] = {};
        for (const [nomeComponente, dadosComponente] of Object.entries(moduloResolvido.componentes)) {
            let componente: InformacaoElementoSintatico;
            if (dadosComponente instanceof FuncaoPadrao) {
                componente = componenteDeFuncaoPadrao(dadosComponente, nomeComponente);
            } else if (dadosComponente instanceof ClasseDeModulo) {
                // A classe é registrada antes da recursão, caso ela precise de si mesma.
                componente = componenteDeClasse(alvo, nomeModulo, nomeComponente, dadosComponente);
                alvo.tiposDefinidosPorBibliotecas[nomeComponente] = dadosComponente;
            } else {
                throw new Error(`Tipo de importação inválida: ${JSON.stringify(dadosComponente)}.`);
            }
            alvo.primitivasConhecidas[nomeModulo][nomeComponente] = componente;
        }
        return true;
    } catch {
        delete alvo.primitivasConhecidas[nomeModulo];
        return false;
    }
}

/**
 * Atribui o tipo de retorno a chamadas de métodos de módulos de biblioteca
 * registrados (por exemplo, `json.analisar(...)`).
 */
export function tiparChamadaDeModulo(alvo: AlvoTipagemBibliotecasInterface, chamada: Chamada): void {
    const entidade = chamada.entidadeChamada;
    if (!(entidade instanceof AcessoMetodo) || entidade.objeto.tipo !== 'módulo') {
        return;
    }
    const objeto = entidade.objeto as any;
    const nomeModulo = objeto?.simbolo?.lexema;
    if (!nomeModulo || !(nomeModulo in alvo.primitivasConhecidas)) {
        return;
    }
    const modulo = alvo.primitivasConhecidas[nomeModulo];
    if (entidade.nomeMetodo in modulo) {
        const tipo = modulo[entidade.nomeMetodo].tipo;
        entidade.tipoRetornoMetodo = tipo;
        chamada.tipo = tipo;
    }
}
