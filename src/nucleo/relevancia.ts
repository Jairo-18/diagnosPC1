/**
 * RELEVANCIA DE PREGUNTAS
 * =======================
 *
 * Decide si una pregunta viene al caso, dado lo que ya se respondió.
 *
 * Es lo que evita el absurdo de preguntarle a un equipo que no prende qué hace
 * su sistema operativo. Sin esto, el motor regresivo elige por discriminación
 * pura: `sintomas_so` aparece en nueve reglas, así que puntúa altísimo aunque
 * el equipo esté muerto, porque ninguna de esas reglas menciona el arranque.
 *
 * OJO CON LA SEMÁNTICA. No es la de una condición de regla:
 *
 *   En una REGLA         un atributo desconocido deja la premisa en suspenso.
 *   En una PRECONDICIÓN  un atributo desconocido vuelve la pregunta NO
 *                        aplicable todavía.
 *
 * Esa diferencia es la que ordena el interrogatorio sin necesidad de fijar un
 * orden a mano: `arranque` no depende de nada, así que es la única que aplica
 * al principio; recién cuando se responde se habilitan las que dependían de él.
 * El orden emerge del conocimiento, no de una lista.
 */

import { UMBRAL_ACTIVACION } from './motorInferencia';
import { BaseHechos } from './baseHechos';
import type { Condicion, Pregunta } from './tipos';

/** Atributos que se consideran ya averiguados, incluidos los que se respondieron "no lo sé". */
export type Conocidas = ReadonlySet<string>;

export function condicionAplica(
  condicion: Condicion,
  hechos: BaseHechos,
  conocidas: Conocidas,
  umbral = UMBRAL_ACTIVACION,
): boolean {
  // Sin el dato no se puede decidir, y a falta de decisión la pregunta espera.
  if (!conocidas.has(condicion.atributo)) return false;

  let mejor = 0;
  for (const valor of condicion.valores) {
    mejor = Math.max(mejor, hechos.cf(condicion.atributo, valor));
  }

  return condicion.operador === 'no_es' ? mejor < umbral : mejor >= umbral;
}

export function preguntaAplica(pregunta: Pregunta, hechos: BaseHechos, conocidas: Conocidas): boolean {
  return pregunta.aplicaSi.every((condicion) => condicionAplica(condicion, hechos, conocidas));
}

/**
 * Depura las respuestas que dejaron de venir al caso.
 *
 * Si alguien marca "arranca normal", responde la pregunta de red y después
 * corrige a "no enciende", la respuesta de red quedaría colgada afirmando un
 * hecho sobre un equipo muerto. El motor razonaría sobre una contradicción sin
 * enterarse. Se repite hasta el punto fijo porque descartar una respuesta puede
 * volver irrelevante a otra que dependía de ella.
 */
export function depurarIrrelevantes(
  preguntas: readonly Pregunta[],
  seleccion: Map<string, Set<string>>,
): readonly string[] {
  const descartadas: string[] = [];

  for (let vuelta = 0; vuelta < preguntas.length; vuelta += 1) {
    const { hechos, conocidas } = estadoDe(seleccion);
    let hubocambio = false;

    for (const pregunta of preguntas) {
      if ((seleccion.get(pregunta.id)?.size ?? 0) === 0) continue;
      if (preguntaAplica(pregunta, hechos, conocidas)) continue;
      seleccion.get(pregunta.id)?.clear();
      descartadas.push(pregunta.id);
      hubocambio = true;
    }

    if (!hubocambio) break;
  }

  return descartadas;
}

function estadoDe(seleccion: ReadonlyMap<string, Set<string>>): {
  hechos: BaseHechos;
  conocidas: Set<string>;
} {
  const hechos = new BaseHechos();
  const conocidas = new Set<string>();

  for (const [atributo, valores] of seleccion) {
    if (valores.size === 0) continue;
    conocidas.add(atributo);
    for (const valor of valores) hechos.afirmar(atributo, valor, 1);
  }

  return { hechos, conocidas };
}
