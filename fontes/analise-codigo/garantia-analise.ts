import * as vscode from 'vscode';

import { obterResultado } from '@designliquido/delegua-lsp/analise/cache-analise';

type AnalisadorSobDemanda = (documento: vscode.TextDocument) => Promise<void>;

let analisadorSobDemanda: AnalisadorSobDemanda | undefined;
const analisesEmAndamento = new Map<string, Promise<void>>();

/**
 * Registra a função que analisa um documento quando um provedor (documentação,
 * definição, dicas de inserção) precisa do resultado e ele não está na cache.
 * O resultado da análise expira (ver `cache-analise` do LSP), e um documento
 * aberto há muito tempo sem edições não seria analisado de novo.
 */
export function registrarAnalisadorSobDemanda(analisador: AnalisadorSobDemanda | undefined): void {
    analisadorSobDemanda = analisador;
    analisesEmAndamento.clear();
}

/**
 * Devolve o resultado da análise do documento, analisando-o se necessário.
 * Análises simultâneas do mesmo documento são compartilhadas.
 */
export async function obterResultadoAnalise(documento: vscode.TextDocument): Promise<any | undefined> {
    const uri = documento.uri.toString();
    const resultado = obterResultado(uri);
    if (resultado || !analisadorSobDemanda) {
        return resultado;
    }

    let analise = analisesEmAndamento.get(uri);
    if (!analise) {
        analise = analisadorSobDemanda(documento)
            .catch((erro) => console.error('Erro ao analisar documento sob demanda:', erro))
            .finally(() => analisesEmAndamento.delete(uri));
        analisesEmAndamento.set(uri, analise);
    }
    await analise;
    return obterResultado(uri);
}
