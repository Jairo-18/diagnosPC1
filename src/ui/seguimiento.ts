/**
 * INTERFAZ — seguimiento en vivo de la consulta
 * =============================================
 *
 * Panel derecho mientras la consulta guiada está abierta. Muestra la agenda de
 * hipótesis actualizándose respuesta a respuesta: cuáles se confirman, cuáles
 * siguen en juego y cuáles quedaron descartadas.
 *
 * Es la parte pedagógica de la ruta regresiva. En el modo progresivo el
 * razonamiento se ve recién al final, de una sola vez; acá se ve ocurrir. Que
 * una hipótesis se caiga sola después de una respuesta enseña más sobre cómo
 * funciona el sistema que cualquier explicación posterior.
 */

import type { Hipotesis } from '../nucleo/motorRegresivo';
import { el, vaciar } from './dom';
import { chipSeveridad, medidor } from './medidor';

export class Seguimiento {
  readonly elemento: HTMLElement;

  private readonly cuerpo: HTMLElement;

  constructor() {
    this.cuerpo = el('div', { clase: 'panel__cuerpo' });
    this.elemento = el('section', { clase: 'panel panel--lectura' }, [
      el('header', { clase: 'panel__cabecera' }, [
        el('span', { clase: 'panel__indice', texto: '02' }),
        el('h2', { clase: 'panel__titulo', texto: 'Agenda de hipótesis' }),
        el('p', { clase: 'panel__nota', texto: 'Encadenamiento hacia atrás' }),
      ]),
      this.cuerpo,
    ]);
  }

  mostrar(hipotesis: readonly Hipotesis[], preguntasHechas: number): void {
    vaciar(this.cuerpo);

    const confirmadas = hipotesis.filter((h) => h.estado === 'confirmada');
    const enJuego = hipotesis.filter((h) => h.estado === 'en-juego');
    const descartadas = hipotesis.filter((h) => h.estado === 'descartada');

    if (preguntasHechas === 0) {
      this.cuerpo.append(
        el('div', { clase: 'reposo' }, [
          el('div', { clase: 'reposo__medidor' }, [medidor(0, true)]),
          el('div', { clase: 'reposo__titulo', texto: 'Todas las hipótesis abiertas' }),
          el('p', {
            clase: 'reposo__texto',
            texto: `Las ${hipotesis.length} fallas del catálogo arrancan en juego. Cada respuesta va a confirmar unas y tumbar otras, y acá vas a ver ocurrir el descarte.`,
          }),
        ]),
      );
      return;
    }

    this.cuerpo.append(
      el('div', { clase: 'marcador' }, [
        marca(confirmadas.length, 'confirmadas', 'marcador__dato--ok'),
        marca(enJuego.length, 'en juego', 'marcador__dato--activo'),
        marca(descartadas.length, 'descartadas', 'marcador__dato--fuera'),
      ]),
    );

    const vivas = [...confirmadas, ...enJuego];
    if (vivas.length === 0) {
      this.cuerpo.append(
        el('p', {
          clase: 'reposo__texto',
          texto: 'Las respuestas dadas descartaron todas las hipótesis del catálogo.',
        }),
      );
    }

    for (const hipotesis1 of vivas) this.cuerpo.append(this.pintarHipotesis(hipotesis1));

    if (descartadas.length > 0) {
      const detalle = el('details', { clase: 'descartadas' }, [
        el('summary', { texto: `${descartadas.length} hipótesis ya descartadas` }),
      ]);
      for (const fuera of descartadas) {
        detalle.append(
          el('div', { clase: 'descartada' }, [
            el('span', { texto: fuera.diagnostico.nombre }),
            el('span', { clase: 'descartada__cf', texto: 'sin frontera' }),
          ]),
        );
      }
      this.cuerpo.append(detalle);
    }
  }

  private pintarHipotesis(hipotesis: Hipotesis): HTMLElement {
    const faltan = hipotesis.frontera.length;

    return el('article', { clase: `hipotesis hipotesis--${hipotesis.estado}` }, [
      el('div', { clase: 'hipotesis__encabezado' }, [
        el('span', {
          clase: `punto punto--${hipotesis.estado}`,
          attrs: { 'aria-hidden': 'true' },
        }),
        el('h4', { clase: 'hipotesis__nombre', texto: hipotesis.diagnostico.nombre }),
        el('span', { clase: 'hipotesis__valor', texto: `${hipotesis.porcentaje}%` }),
      ]),
      medidor(hipotesis.porcentaje, hipotesis.estado !== 'confirmada'),
      el('div', { clase: 'hipotesis__meta' }, [
        chipSeveridad(hipotesis.diagnostico.severidad),
        el('span', {
          clase: 'cf',
          texto:
            hipotesis.estado === 'confirmada'
              ? 'certeza suficiente'
              : faltan === 0
                ? 'sin datos pendientes'
                : `faltan ${faltan} ${faltan === 1 ? 'dato' : 'datos'} por averiguar`,
        }),
      ]),
    ]);
  }
}

function marca(valor: number, etiqueta: string, clase: string): HTMLElement {
  return el('div', { clase: `marcador__dato ${clase}` }, [
    el('span', { clase: 'marcador__valor', texto: String(valor) }),
    el('span', { clase: 'marcador__etiqueta', texto: etiqueta }),
  ]);
}
