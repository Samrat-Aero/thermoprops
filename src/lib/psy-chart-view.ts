import type { Bounds } from './chart';
import { renderPsychroChart, type PsyChartModel, type PsyMarker } from './psychro-chart';

export interface PsyChartElements {
	box: HTMLElement;
	canvas: HTMLElement;
	readout: HTMLElement;
	viewButtons: HTMLButtonElement[];
	zoomIn: HTMLElement;
	zoomOut: HTMLElement;
	zoomReset: HTMLButtonElement;
}

/** Wires the psychrometric chart: standard/full range, +/- zoom, Ctrl/Cmd+wheel zoom, mouse-drag pan, cursor readout. */
export function createPsyChartView(el: PsyChartElements) {
	let model: PsyChartModel | null = null;
	let markers: PsyMarker[] = [];
	let joins: [number, number][] = [];
	let view: 'standard' | 'full' = 'standard';
	let userBounds: Bounds | null = null;
	let lastBounds: Bounds | null = null;
	let toData: ((x: number, y: number) => { x: number; y: number }) | null = null;

	function draw() {
		if (!model) return;
		const base = view === 'standard' ? model.standard : model.full;
		const b: Bounds = userBounds ?? { ...base };
		if (!userBounds) {
			for (const m of markers) {
				if (m.T_C > b.xmax) b.xmax = Math.ceil(m.T_C / 5) * 5;
				if (m.T_C < b.xmin) b.xmin = Math.floor(m.T_C / 5) * 5;
				if (m.W > b.ymax) b.ymax = Math.ceil(m.W * 200) / 200 + 0.005;
			}
		}
		const geo = renderPsychroChart(model, { bounds: b, markers, joins });
		el.canvas.innerHTML = geo.svg;
		toData = geo.toData;
		lastBounds = geo.bounds;
		el.box.classList.remove('hidden');
		el.viewButtons.forEach((btn) => {
			const on = btn.dataset.view === view && !userBounds;
			btn.setAttribute('aria-pressed', String(on));
			btn.classList.toggle('bg-surface-alt', on);
			btn.classList.toggle('text-text', on);
			btn.classList.toggle('text-text-muted', !on);
		});
		el.zoomReset.disabled = !userBounds;
		el.zoomReset.classList.toggle('opacity-50', !userBounds);
	}

	function zoomBy(factor: number, anchor?: { x: number; y: number }) {
		if (!lastBounds || !model) return;
		const b = lastBounds;
		const ax = anchor?.x ?? (b.xmin + b.xmax) / 2;
		const ay = anchor?.y ?? (b.ymin + b.ymax) / 2;
		const f = model.full;
		const spanX = Math.min((f.xmax - f.xmin) * 1.5, Math.max((f.xmax - f.xmin) / 100, (b.xmax - b.xmin) * factor));
		const spanY = Math.min((f.ymax - f.ymin) * 1.5, Math.max((f.ymax - f.ymin) / 100, (b.ymax - b.ymin) * factor));
		const fxr = (ax - b.xmin) / (b.xmax - b.xmin);
		const fyr = (ay - b.ymin) / (b.ymax - b.ymin);
		userBounds = { xmin: ax - fxr * spanX, xmax: ax - fxr * spanX + spanX, ymin: ay - fyr * spanY, ymax: ay - fyr * spanY + spanY };
		draw();
	}

	el.zoomIn.addEventListener('click', () => zoomBy(0.7));
	el.zoomOut.addEventListener('click', () => zoomBy(1 / 0.7));
	el.zoomReset.addEventListener('click', () => {
		userBounds = null;
		draw();
	});
	el.viewButtons.forEach((btn) =>
		btn.addEventListener('click', () => {
			view = btn.dataset.view as 'standard' | 'full';
			userBounds = null;
			draw();
		})
	);

	function svgPoint(e: MouseEvent | WheelEvent | PointerEvent) {
		const svg = el.canvas.querySelector('svg');
		if (!svg) return null;
		const r = svg.getBoundingClientRect();
		const vb = svg.viewBox.baseVal;
		return { px: ((e.clientX - r.left) / r.width) * vb.width, py: ((e.clientY - r.top) / r.height) * vb.height };
	}
	el.canvas.addEventListener(
		'wheel',
		(e) => {
			if (!(e.ctrlKey || e.metaKey) || !toData) return;
			const sp = svgPoint(e);
			if (!sp) return;
			e.preventDefault();
			zoomBy(e.deltaY < 0 ? 0.8 : 1.25, toData(sp.px, sp.py));
		},
		{ passive: false }
	);
	let drag: { start: { px: number; py: number }; b: Bounds; toData: (x: number, y: number) => { x: number; y: number } } | null = null;
	el.canvas.addEventListener('pointerdown', (e) => {
		if (e.pointerType !== 'mouse' || e.button !== 0 || !toData || !lastBounds) return;
		const sp = svgPoint(e);
		if (sp) drag = { start: sp, b: lastBounds, toData };
	});
	window.addEventListener('pointerup', () => (drag = null));
	el.canvas.addEventListener('mousemove', (e) => {
		const sp = svgPoint(e);
		if (!sp || !toData) return;
		if (drag && e.buttons & 1) {
			const a = drag.toData(drag.start.px, drag.start.py);
			const c = drag.toData(sp.px, sp.py);
			const dx = c.x - a.x;
			const dy = c.y - a.y;
			userBounds = { xmin: drag.b.xmin - dx, xmax: drag.b.xmax - dx, ymin: drag.b.ymin - dy, ymax: drag.b.ymax - dy };
			draw();
			return;
		}
		const p = toData(sp.px, sp.py);
		el.readout.textContent = `cursor: T ≈ ${parseFloat(p.x.toPrecision(4))} °C, W ≈ ${parseFloat(p.y.toPrecision(3))} kg/kg`;
	});
	el.canvas.addEventListener('mouseleave', () => (el.readout.textContent = ''));

	return {
		show(m: PsyChartModel, mk: PsyMarker[], j: [number, number][] = []) {
			model = m;
			markers = mk;
			joins = j;
			view = 'standard';
			userBounds = null;
			draw();
		},
		hide() {
			el.box.classList.add('hidden');
		},
	};
}
