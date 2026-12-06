// WCAG contrast maths, used by the accessibility test so a palette change
// cannot quietly drop body text below the AA bar.

export interface Rgb {
	r: number;
	g: number;
	b: number;
}

export function hexToRgb(hex: string): Rgb {
	const clean = hex.replace(/^#/, "");
	const value =
		clean.length === 3
			? clean
					.split("")
					.map((part) => part + part)
					.join("")
			: clean;
	const number = Number.parseInt(value, 16);
	return {
		r: (number >> 16) & 0xff,
		g: (number >> 8) & 0xff,
		b: number & 0xff,
	};
}

function channel(value: number): number {
	const v = value / 255;
	return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
	const { r, g, b } = hexToRgb(hex);
	return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** The WCAG contrast ratio: 1 for identical colours, 21 for black on white. */
export function contrastRatio(a: string, b: string): number {
	const first = luminance(a);
	const second = luminance(b);
	const light = Math.max(first, second);
	const dark = Math.min(first, second);
	return (light + 0.05) / (dark + 0.05);
}
