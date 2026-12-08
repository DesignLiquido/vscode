import { Classe, FuncaoDeclaracao } from '@designliquido/delegua/declaracoes';
import { criarClassesNativas } from '@designliquido/delegua/analisador-semantico/classes-nativas';

/**
 * Descrições das classes que o interpretador de Delégua define no escopo global,
 * sem declaração em código-fonte. Os membros vêm do núcleo (`criarClassesNativas`).
 */
const descricoesClassesNativas: { [nome: string]: string } = {
    Objeto:
        'Classe base de todas as classes. Uma classe declarada sem `herda` herda ' +
        'implicitamente de `Objeto`.',
    Excecao:
        'Classe base das exceções. Uma exceção é lançada com `falhar` e capturada com ' +
        '`tente ... pegue`. Classes de erro próprias herdam de `Excecao` e repassam a ' +
        'mensagem com `super.construtor(mensagem)`.',
};

export interface MembroClasseNativa {
    nome: string;
    assinatura: string;
}

export interface ClasseNativa {
    nome: string;
    descricao: string;
    metodos: MembroClasseNativa[];
    propriedades: MembroClasseNativa[];
}

function assinaturaMetodo(metodo: FuncaoDeclaracao): string {
    const parametros = (metodo.funcao?.parametros || [])
        .map((parametro: any) => `${parametro.nome.lexema}: ${parametro.tipoDado || 'qualquer'}`)
        .join(', ');
    const nome = metodo.simbolo.lexema;
    const tipoRetorno = metodo.funcao?.tipo || 'qualquer';
    return nome === 'construtor' ? `construtor(${parametros})` : `${nome}(${parametros}): ${tipoRetorno}`;
}

function converterClasse(classe: Classe): ClasseNativa {
    const nome = classe.simbolo.lexema;
    return {
        nome,
        descricao: descricoesClassesNativas[nome] || '',
        metodos: (classe.metodos || []).map((metodo) => ({
            nome: metodo.simbolo.lexema,
            assinatura: assinaturaMetodo(metodo),
        })),
        propriedades: (classe.propriedades || []).map((propriedade: any) => ({
            nome: propriedade.nome.lexema,
            assinatura: `${propriedade.nome.lexema}: ${propriedade.tipo || 'qualquer'}`,
        })),
    };
}

let classesNativas: ClasseNativa[] | undefined;

/** Classes nativas de Delégua (`Objeto`, `Excecao`), com membros e descrição. */
export function obterClassesNativas(): ClasseNativa[] {
    if (!classesNativas) {
        try {
            classesNativas = criarClassesNativas().map(converterClasse);
        } catch {
            classesNativas = [];
        }
    }
    return classesNativas;
}

export function obterClasseNativa(nome: string): ClasseNativa | undefined {
    return obterClassesNativas().find((classe) => classe.nome === nome);
}
