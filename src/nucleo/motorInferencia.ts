/**
 * MOTOR DE INFERENCIA
 * ===================
 *
 * Componente 3 de 4 del sistema experto. Acá NO hay IA generativa, no hay
 * modelos ni estadística: hay razonamiento simbólico puro, determinista y
 * auditable. La misma entrada produce siempre la misma salida, y siempre se
 * puede reconstruir el porqué.
 *
 * Estrategia: ENCADENAMIENTO HACIA ADELANTE (forward chaining), guiado por datos.
 *
 *   1. Parte de los hechos observados.
 *   2. En cada ciclo evalúa TODAS las reglas contra la base de hechos.
 *   3. Las reglas cuyas premisas se cumplen aportan certeza a su conclusión.
 *   4. Esa conclusión puede ser un hecho intermedio, que habilita otras reglas.
 *   5. Repite hasta que un ciclo completo no cambie nada (punto fijo).
 *
 * El paso 4 es lo que convierte esto en un motor de inferencia y no en una
 * tabla de búsqueda: el conocimiento se ENCADENA. R01 deduce `sin_alimentacion`
 * a partir de lo que vio el técnico, y R03 concluye la falla de la fuente a
 * partir de ese síntoma deducido, sin haberlo observado jamás de forma directa.
 *
 * Propagación de certeza:
 *
 *     CF(conclusión) = CF(regla) x min(CF de todas las premisas)
 *
 * El mínimo, porque una cadena de razonamiento no puede ser más fuerte que su
 * eslabón más débil. Los aportes de distintas reglas sobre un mismo hecho se
 * combinan con la fórmula de MYCIN (ver `baseHechos.combinarCf`).
 */

import type { BaseConocimiento } from './baseConocimiento';
import { BaseHechos, EPSILON, ORIGEN_USUARIO } from './baseHechos';
import type { Condicion, Diagnostico, Regla } from './tipos';

/**
 * Un hecho por debajo de este CF es evidencia demasiado débil para activar una
 * premisa. Evita que el ruido se propague por la cadena de razonamiento.
 */
export const UMBRAL_ACTIVACION = 0.2;

/** CF mínimo para presentarle un diagnóstico al técnico. */
export const UMBRAL_REPORTE = 0.25;

export const MAX_CICLOS = 25;

// --------------------------------------------------------------------------- //
// Resultados                                                                   //
// --------------------------------------------------------------------------- //

export interface PremisaSatisfecha {
  readonly atributo: string;
  readonly valor: string;
  readonly cf: number;
}

/** Registro de una regla que se activó. Es la unidad de la traza. */
export interface Disparo {
  readonly ciclo: number;
  readonly reglaId: string;
  readonly descripcion: string;
  readonly premisas: readonly PremisaSatisfecha[];
  readonly cfPremisas: number;
  readonly cfRegla: number;
  readonly cfAportado: number;
  readonly conclusionAtributo: string;
  readonly conclusionValor: string;
}

export type NivelCerteza = 'Muy probable' | 'Probable' | 'Posible' | 'Poco probable';

export interface DiagnosticoPuntuado {
  readonly diagnostico: Diagnostico;
  readonly cf: number;
  readonly porcentaje: number;
  readonly nivel: NivelCerteza;
  readonly reglas: readonly string[];
}

export interface Resultado {
  readonly diagnosticos: readonly DiagnosticoPuntuado[];
  /** Concluidos pero por debajo del umbral de reporte: descartados por débiles. */
  readonly descartados: readonly DiagnosticoPuntuado[];
  readonly hechos: BaseHechos;
  readonly traza: readonly Disparo[];
  readonly ciclos: number;
}

// -- explicación ------------------------------------------------------------ //

export interface PremisaExplicada {
  readonly etiqueta: string;
  readonly cf: number;
  readonly origen: 'observado' | 'deducido';
  readonly subarbol: NodoExplicacion | null;
}

export interface SoporteExplicado {
  readonly reglaId: string;
  readonly descripcion: string;
  readonly cfRegla: number;
  readonly cfPremisas: number;
  readonly cfAportado: number;
  readonly premisas: readonly PremisaExplicada[];
}

export interface NodoExplicacion {
  readonly atributo: string;
  readonly valor: string;
  readonly etiqueta: string;
  readonly cf: number;
  readonly soportes: readonly SoporteExplicado[];
  /** true si este nodo ya se desarrolló antes en el árbol (corte de ciclo). */
  readonly repetido: boolean;
}

// --------------------------------------------------------------------------- //
// Motor                                                                        //
// --------------------------------------------------------------------------- //

export interface OpcionesMotor {
  readonly umbralActivacion?: number;
  readonly umbralReporte?: number;
  readonly maxCiclos?: number;
}

export class MotorInferencia {
  private readonly umbralActivacion: number;
  private readonly umbralReporte: number;
  private readonly maxCiclos: number;

  constructor(
    private readonly kb: BaseConocimiento,
    opciones: OpcionesMotor = {},
  ) {
    this.umbralActivacion = opciones.umbralActivacion ?? UMBRAL_ACTIVACION;
    this.umbralReporte = opciones.umbralReporte ?? UMBRAL_REPORTE;
    this.maxCiclos = opciones.maxCiclos ?? MAX_CICLOS;
  }

  // -- ciclo de inferencia -------------------------------------------------- //

  inferir(hechosIniciales: BaseHechos): Resultado {
    const hechos = hechosIniciales.clonar();
    const traza: Disparo[] = [];
    let ciclo = 0;

    while (ciclo < this.maxCiclos) {
      ciclo += 1;
      let huboCambios = false;

      for (const regla of this.kb.reglas) {
        const evaluacion = this.evaluarPremisas(regla, hechos);
        if (evaluacion === null) continue;

        const cfAportado = regla.cf * evaluacion.cfPremisas;
        if (Math.abs(cfAportado) < EPSILON) continue;

        const cambio = hechos.registrar(
          regla.conclusion.atributo,
          regla.conclusion.valor,
          cfAportado,
          regla.id,
        );
        if (!cambio) continue;

        huboCambios = true;
        traza.push({
          ciclo,
          reglaId: regla.id,
          descripcion: regla.descripcion,
          premisas: evaluacion.premisas,
          cfPremisas: evaluacion.cfPremisas,
          cfRegla: regla.cf,
          cfAportado,
          conclusionAtributo: regla.conclusion.atributo,
          conclusionValor: regla.conclusion.valor,
        });
      }

      // Punto fijo: ninguna regla aportó información nueva, no hay nada más que deducir.
      if (!huboCambios) break;
    }

    const { aceptados, descartados } = this.puntuar(hechos);
    return { diagnosticos: aceptados, descartados, hechos, traza, ciclos: ciclo };
  }

  // -- pattern matching ----------------------------------------------------- //

  /**
   * Evalúa el antecedente completo de una regla.
   *
   * Devuelve el CF del antecedente y las premisas que lo satisficieron, o
   * `null` si alguna condición no se cumple. El CF del antecedente es el MÍNIMO
   * de las premisas: la conjunción vale lo que vale su eslabón más débil.
   */
  private evaluarPremisas(
    regla: Regla,
    hechos: BaseHechos,
  ): { cfPremisas: number; premisas: readonly PremisaSatisfecha[] } | null {
    let cfMinimo = 1;
    const premisas: PremisaSatisfecha[] = [];

    for (const condicion of regla.condiciones) {
      const evaluada = this.evaluarCondicion(condicion, hechos);
      if (evaluada === null) return null;
      premisas.push(evaluada);
      cfMinimo = Math.min(cfMinimo, evaluada.cf);
    }

    return { cfPremisas: cfMinimo, premisas };
  }

  private evaluarCondicion(condicion: Condicion, hechos: BaseHechos): PremisaSatisfecha | null {
    const { atributo, operador, valores } = condicion;

    if (operador === 'es') {
      const valor = valores[0] as string;
      const cf = hechos.cf(atributo, valor);
      return cf >= this.umbralActivacion ? { atributo, valor, cf } : null;
    }

    if (operador === 'en') {
      const mejor = hechos.cfMaximo(atributo, valores);
      if (!mejor || mejor.cf < this.umbralActivacion) return null;
      return { atributo, valor: mejor.valor, cf: mejor.cf };
    }

    // no_es: se cumple mientras el hecho NO esté afirmado con fuerza suficiente.
    const valor = valores[0] as string;
    const cf = hechos.cf(atributo, valor);
    if (cf >= this.umbralActivacion) return null;
    return { atributo, valor: `no:${valor}`, cf: 1 - Math.max(0, cf) };
  }

  // -- puntuación ----------------------------------------------------------- //

  private puntuar(hechos: BaseHechos): {
    aceptados: DiagnosticoPuntuado[];
    descartados: DiagnosticoPuntuado[];
  } {
    const aceptados: DiagnosticoPuntuado[] = [];
    const descartados: DiagnosticoPuntuado[] = [];

    for (const hecho of hechos.hechos('falla')) {
      const diagnostico = this.kb.diagnosticos.get(hecho.valor);
      if (!diagnostico) continue;

      const puntuado: DiagnosticoPuntuado = {
        diagnostico,
        cf: hecho.cf,
        porcentaje: Math.round(Math.max(0, hecho.cf) * 100),
        nivel: nivelDe(hecho.cf),
        reglas: hecho.origenes.filter((o) => o !== ORIGEN_USUARIO),
      };

      (hecho.cf >= this.umbralReporte ? aceptados : descartados).push(puntuado);
    }

    aceptados.sort((a, b) => b.cf - a.cf);
    descartados.sort((a, b) => b.cf - a.cf);
    return { aceptados, descartados };
  }

  // -- explicación ---------------------------------------------------------- //

  /**
   * Reconstruye el árbol de razonamiento que llevó a un hecho.
   *
   * Esta es la capacidad que separa a un sistema experto de una caja negra: el
   * técnico puede auditar POR QUÉ el sistema concluyó lo que concluyó, y decidir
   * si está de acuerdo. Un diagnóstico sin explicación no es conocimiento, es fe.
   */
  explicar(resultado: Resultado, atributo: string, valor: string): NodoExplicacion | null {
    return this.construirNodo(resultado, atributo, valor, new Set());
  }

  private construirNodo(
    resultado: Resultado,
    atributo: string,
    valor: string,
    visitados: Set<string>,
  ): NodoExplicacion | null {
    const clave = `${atributo}=${valor}`;
    const etiqueta = this.kb.etiqueta(atributo, valor);
    const cf = resultado.hechos.cf(atributo, valor);

    if (visitados.has(clave)) {
      return { atributo, valor, etiqueta, cf, soportes: [], repetido: true };
    }
    visitados.add(clave);

    // Solo el último disparo de cada regla refleja su aporte final vigente.
    const ultimos = new Map<string, Disparo>();
    for (const disparo of resultado.traza) {
      if (disparo.conclusionAtributo === atributo && disparo.conclusionValor === valor) {
        ultimos.set(disparo.reglaId, disparo);
      }
    }
    if (ultimos.size === 0) return null;

    const soportes: SoporteExplicado[] = [...ultimos.values()]
      .sort((a, b) => Math.abs(b.cfAportado) - Math.abs(a.cfAportado))
      .map((disparo) => ({
        reglaId: disparo.reglaId,
        descripcion: disparo.descripcion,
        cfRegla: disparo.cfRegla,
        cfPremisas: disparo.cfPremisas,
        cfAportado: disparo.cfAportado,
        premisas: disparo.premisas.map((premisa) => {
          const negada = premisa.valor.startsWith('no:');
          const valorReal = negada ? premisa.valor.slice(3) : premisa.valor;
          const observado = resultado.hechos.fueObservado(premisa.atributo, valorReal);
          const etiquetaPremisa = negada
            ? `NO ocurre: ${this.kb.etiqueta(premisa.atributo, valorReal)}`
            : this.kb.etiqueta(premisa.atributo, valorReal);

          return {
            etiqueta: etiquetaPremisa,
            cf: premisa.cf,
            origen: observado || negada ? ('observado' as const) : ('deducido' as const),
            subarbol:
              observado || negada
                ? null
                : this.construirNodo(resultado, premisa.atributo, valorReal, visitados),
          };
        }),
      }));

    return { atributo, valor, etiqueta, cf, soportes, repetido: false };
  }
}

function nivelDe(cf: number): NivelCerteza {
  if (cf >= 0.8) return 'Muy probable';
  if (cf >= 0.6) return 'Probable';
  if (cf >= 0.4) return 'Posible';
  return 'Poco probable';
}
