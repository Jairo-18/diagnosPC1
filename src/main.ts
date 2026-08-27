/**
 * DiagnosPC — punto de entrada
 * ============================
 *
 * Ensambla las cuatro piezas del sistema experto y las conecta:
 *
 *   1. BASE DE CONOCIMIENTO  knowledge_base.json -> baseConocimiento.ts
 *   2. BASE DE HECHOS        baseHechos.ts
 *   3. MOTOR DE INFERENCIA   motorInferencia.ts (progresivo)
 *                            motorRegresivo.ts  (regresivo)
 *   4. INTERFAZ              app.ts + formulario / panelConsulta / lectura / seguimiento
 *
 * Ninguna pieza conoce los detalles de las otras. Los dos motores no se conocen
 * entre sí; la interfaz no sabe cómo se razona. Por eso se pudo agregar una
 * segunda estrategia de razonamiento sin tocar una línea de la primera.
 */

import './estilos.css';

import datosCrudos from '../knowledge_base.json';
import { cargarBaseConocimiento, ErrorBaseConocimiento } from './nucleo/baseConocimiento';
import { App } from './ui/app';
import { el } from './ui/dom';

const CLAVE_TEMA = 'diagnospc:tema';

function arrancar(raiz: HTMLElement): void {
  const kb = cargarBaseConocimiento(datosCrudos as unknown);
  const app = new App(kb);

  raiz.append(
    construirBarra(kb.meta.nombre, kb.meta.dominio, [
      ['preguntas', kb.preguntas.length],
      ['reglas', kb.reglas.length],
      ['fallas', kb.diagnosticos.size],
    ]),
    app.elemento,
  );
}

function construirBarra(
  nombre: string,
  dominio: string,
  datos: ReadonlyArray<[string, number]>,
): HTMLElement {
  const lecturaBarra = el('div', { clase: 'lectura-barra' });
  for (const [etiqueta, valor] of datos) {
    lecturaBarra.append(
      el('span', { clase: 'lectura-barra__dato' }, [
        el('b', { texto: String(valor) }),
        document.createTextNode(` ${etiqueta}`),
      ]),
    );
  }

  return el('header', { clase: 'barra' }, [
    el('div', { clase: 'marca' }, [
      el('h1', { clase: 'marca__nombre', texto: nombre }),
      el('span', { clase: 'marca__dominio', texto: dominio }),
    ]),
    lecturaBarra,
    construirBotonTema(),
  ]);
}

/**
 * Tres estados de tema, no dos: claro, oscuro y "el que use el sistema".
 * Sin elección explícita no se estampa nada y manda `prefers-color-scheme`.
 */
function construirBotonTema(): HTMLElement {
  const boton = el('button', { clase: 'tema', attrs: { type: 'button' } });

  const aplicar = (tema: string | null): void => {
    if (tema) document.documentElement.dataset['tema'] = tema;
    else delete document.documentElement.dataset['tema'];
    boton.textContent = tema === 'claro' ? 'tema claro' : tema === 'oscuro' ? 'tema oscuro' : 'tema sistema';
    boton.setAttribute('aria-label', `Cambiar tema. Actual: ${tema ?? 'sistema'}`);
  };

  aplicar(localStorage.getItem(CLAVE_TEMA));

  boton.addEventListener('click', () => {
    const actual = localStorage.getItem(CLAVE_TEMA);
    const siguiente = actual === null ? 'claro' : actual === 'claro' ? 'oscuro' : null;
    if (siguiente) localStorage.setItem(CLAVE_TEMA, siguiente);
    else localStorage.removeItem(CLAVE_TEMA);
    aplicar(siguiente);
  });

  return boton;
}

function mostrarFallo(raiz: HTMLElement, error: unknown): void {
  const esDeConocimiento = error instanceof ErrorBaseConocimiento;
  raiz.append(
    el('div', { clase: 'fallo' }, [
      el('h1', {
        clase: 'fallo__titulo',
        texto: esDeConocimiento
          ? 'La base de conocimiento no se pudo cargar'
          : 'La aplicación no pudo arrancar',
      }),
      el('p', {
        texto: esDeConocimiento
          ? 'Revisá knowledge_base.json: hay reglas que apuntan a valores o diagnósticos que no existen. El detalle indica qué regla y qué referencia.'
          : 'Ocurrió un error inesperado durante el arranque.',
      }),
      el('pre', { clase: 'fallo__detalle', texto: error instanceof Error ? error.message : String(error) }),
    ]),
  );
}

const raiz = document.getElementById('app');
if (raiz) {
  try {
    arrancar(raiz);
  } catch (error) {
    mostrarFallo(raiz, error);
  }
}
