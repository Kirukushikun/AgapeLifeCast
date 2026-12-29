/**
 * Lyrics editor model.
 *
 * A song is edited as a flat list of tokens: words, line breaks and markers.
 *  - A section marker (Verse, Chorus…) starts a new labelled slide.
 *  - A slice marker starts a new slide that keeps the current label.
 * Markers can sit between lines or between two words of the same line;
 * in the latter case the line is split across the two slides.
 *
 * The same structure round-trips through a plain-text form used by the
 * "Edit text" view:  [Chorus] starts a section, // slices.
 */

export const SECTION_TYPES = {
    verse: { name: 'Verse', key: 'V' },
    pre: { name: 'Pre-Chorus', key: 'P' },
    chorus: { name: 'Chorus', key: 'C' },
    bridge: { name: 'Bridge', key: 'B' },
    tag: { name: 'Tag', key: 'T' },
    intro: { name: 'Intro', key: 'I' },
    outro: { name: 'Outro', key: 'O' },
} as const;

export type SectionType = keyof typeof SECTION_TYPES;

export type Token =
    | { id: string; k: 'w'; text: string }
    | { id: string; k: 'br' }
    | { id: string; k: 'sec'; type: SectionType; custom?: string }
    | { id: string; k: 'cut' };

export interface Slide {
    label: string | null;
    content: string;
    type: SectionType | null;
}

let seq = 0;
export const uid = () => `t${++seq}`;

export function labelToType(
    label: string | null | undefined,
): SectionType | null {
    if (!label) {
        return null;
    }

    const l = label.trim().toLowerCase();

    if (/^v(erse)?\s*\d*$/.test(l)) {
        return 'verse';
    }

    if (/^(pc|pre[- ]?chorus)\s*\d*$/.test(l)) {
        return 'pre';
    }

    if (/^(c|chorus|refrain)\s*\d*$/.test(l)) {
        return 'chorus';
    }

    if (/^(b|bridge)\s*\d*$/.test(l)) {
        return 'bridge';
    }

    if (/^(t|tag)\s*\d*$/.test(l)) {
        return 'tag';
    }

    if (/^(i|intro)$/.test(l)) {
        return 'intro';
    }

    if (/^(o|outro)$/.test(l)) {
        return 'outro';
    }

    return null;
}

/** Display labels for every section marker: verses are numbered in order. */
export function sectionLabels(tokens: Token[]): Map<string, string> {
    const labels = new Map<string, string>();
    let verse = 0;

    for (const t of tokens) {
        if (t.k !== 'sec') {
            continue;
        }

        if (t.custom) {
            labels.set(t.id, t.custom);
        } else if (t.type === 'verse') {
            labels.set(t.id, `Verse ${++verse}`);
        } else {
            labels.set(t.id, SECTION_TYPES[t.type].name);
        }
    }

    return labels;
}

/** Tokens → slides. Empty slides are dropped; a marker on an empty slide only changes the label. */
export function deriveSlides(tokens: Token[]): Slide[] {
    const labels = sectionLabels(tokens);
    const slides: Slide[] = [];
    let label: string | null = null;
    let type: SectionType | null = null;
    let lines: string[][] = [[]];

    const flush = () => {
        const content = lines
            .map((l) => l.join(' ').trim())
            .filter(Boolean)
            .join('\n');

        if (content) {
            slides.push({ label, content, type });
        }

        lines = [[]];
    };

    for (const t of tokens) {
        if (t.k === 'w') {
            lines[lines.length - 1].push(t.text);
        } else if (t.k === 'br') {
            lines.push([]);
        } else if (t.k === 'cut') {
            flush();
        } else {
            flush();
            label = labels.get(t.id) ?? null;
            type = t.type;
        }
    }

    flush();

    return slides;
}

/** Slide index each token belongs to (for colouring), or -1 for markers. */
export function slideIndexOf(tokens: Token[]): number[] {
    const out: number[] = [];
    let idx = 0;
    let hasContent = false;

    for (const t of tokens) {
        if (t.k === 'sec' || t.k === 'cut') {
            if (hasContent) {
                idx++;
                hasContent = false;
            }

            out.push(-1);
        } else {
            if (t.k === 'w') {
                hasContent = true;
            }

            out.push(idx);
        }
    }

    return out;
}

/** Saved slides → tokens. A new label starts a section; the same label again becomes a slice. */
export function tokensFromSlides(
    slides: { label: string | null; content: string }[],
): Token[] {
    const tokens: Token[] = [];
    let prev: string | null | undefined;
    slides.forEach((s, i) => {
        const label = s.label?.trim() || null;

        if (i > 0) {
            tokens.push({ id: uid(), k: 'br' });
        }

        if (label && label !== prev) {
            const type = labelToType(label);
            const sec: Token = { id: uid(), k: 'sec', type: type ?? 'verse' };

            if (!type) {
                sec.custom = label;
            }

            tokens.push(sec);
        } else if (i > 0) {
            tokens.push({ id: uid(), k: 'cut' });
        }

        s.content.split('\n').forEach((line, li) => {
            if (li > 0) {
                tokens.push({ id: uid(), k: 'br' });
            }

            line.split(/\s+/)
                .filter(Boolean)
                .forEach((w) => tokens.push({ id: uid(), k: 'w', text: w }));
        });
        prev = label;
    });

    return tokens;
}

// ── Plain-text form ──────────────────────────────────────────────

const MARKER_RE = /\[[^\]\n]+\]|\/\/|\S+/g;

/** Text with optional [Section] and // markers → tokens. */
export function tokensFromText(text: string): Token[] {
    const tokens: Token[] = [];
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    lines.forEach((line, li) => {
        const parts = line.match(MARKER_RE) ?? [];
        const onlyMarkers =
            parts.length > 0 &&
            parts.every((p) => p === '//' || /^\[.+\]$/.test(p));

        for (const p of parts) {
            if (p === '//') {
                tokens.push({ id: uid(), k: 'cut' });
            } else if (/^\[.+\]$/.test(p)) {
                const label = p.slice(1, -1).trim();
                const type = labelToType(label);
                const sec: Token = {
                    id: uid(),
                    k: 'sec',
                    type: type ?? 'verse',
                };

                // Keep unknown labels ("Ending", "Vamp"…) as written; numbered verses are renumbered automatically
                if (!type) {
                    sec.custom = label;
                }

                tokens.push(sec);
            } else {
                tokens.push({ id: uid(), k: 'w', text: p });
            }
        }

        // A line holding only markers does not create a line of lyrics
        if (li < lines.length - 1 && !onlyMarkers) {
            tokens.push({ id: uid(), k: 'br' });
        }
    });

    return tokens;
}

/** Tokens → text with markers. Markers at the start of a line get their own line. */
export function textFromTokens(tokens: Token[]): string {
    const labels = sectionLabels(tokens);
    let out = '';
    let atLineStart = true;

    for (const t of tokens) {
        if (t.k === 'br') {
            out += '\n';
            atLineStart = true;
            continue;
        }

        const piece =
            t.k === 'w'
                ? t.text
                : t.k === 'cut'
                  ? '//'
                  : `[${labels.get(t.id)}]`;
        const isMarker = t.k !== 'w';

        if (isMarker && atLineStart) {
            out += piece + '\n';
            continue;
        }

        out += (atLineStart ? '' : ' ') + piece;
        atLineStart = false;
    }

    return out.replace(/\n+$/, '');
}

export function plainText(tokens: Token[]): string {
    return textFromTokens(tokens.filter((t) => t.k === 'w' || t.k === 'br'));
}

// ── Automatic splitting ──────────────────────────────────────────

const norm = (s: string) =>
    s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

/**
 * Plain lyrics → tokens: each stanza (blank-line separated) becomes a section;
 * a stanza that appears more than once is labelled Chorus, the others Verse.
 * Stanzas longer than `linesPerSlide` are sliced into even chunks.
 */
export function autoSplit(text: string, linesPerSlide: number | null): Token[] {
    const stanzas = text
        .replace(/\r\n?/g, '\n')
        .split(/\n\s*\n/)
        .map((s) =>
            s
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean),
        )
        .filter((s) => s.length > 0);

    const counts = new Map<string, number>();
    stanzas.forEach((s) =>
        counts.set(norm(s.join(' ')), (counts.get(norm(s.join(' '))) ?? 0) + 1),
    );

    const tokens: Token[] = [];
    let prevType: SectionType | null = null;
    stanzas.forEach((lines, si) => {
        const type: SectionType =
            (counts.get(norm(lines.join(' '))) ?? 0) > 1 && lines.length > 1
                ? 'chorus'
                : 'verse';

        if (si > 0) {
            tokens.push({ id: uid(), k: 'br' }, { id: uid(), k: 'br' });
        }

        // Two choruses in a row stay one section, separated by a slice
        tokens.push(
            type === 'chorus' && prevType === 'chorus'
                ? { id: uid(), k: 'cut' }
                : { id: uid(), k: 'sec', type },
        );
        prevType = type;

        const chunks = chunkLines(lines, linesPerSlide);
        chunks.forEach((chunk, ci) => {
            if (ci > 0) {
                tokens.push({ id: uid(), k: 'br' }, { id: uid(), k: 'cut' });
            }

            chunk.forEach((line, li) => {
                if (li > 0) {
                    tokens.push({ id: uid(), k: 'br' });
                }

                line.split(/\s+/)
                    .filter(Boolean)
                    .forEach((w) =>
                        tokens.push({ id: uid(), k: 'w', text: w }),
                    );
            });
        });
    });

    return tokens;
}

function chunkLines(lines: string[], max: number | null): string[][] {
    if (!max || lines.length <= max) {
        return [lines];
    }

    const n = Math.ceil(lines.length / max);
    const size = Math.ceil(lines.length / n);
    const out: string[][] = [];

    for (let i = 0; i < lines.length; i += size) {
        out.push(lines.slice(i, i + size));
    }

    return out;
}

// ── Editing operations ───────────────────────────────────────────

/** Insert a new marker, or move an existing one, so it sits before token index `at`. */
export function placeMarker(
    tokens: Token[],
    at: number,
    marker: Token,
): Token[] {
    const from = tokens.findIndex((t) => t.id === marker.id);
    const next = tokens.slice();
    let target = at;

    if (from !== -1) {
        next.splice(from, 1);

        if (from < target) {
            target--;
        }
    }

    next.splice(target, 0, marker);

    return next;
}

export function removeToken(tokens: Token[], id: string): Token[] {
    return tokens.filter((t) => t.id !== id);
}

export function replaceToken(
    tokens: Token[],
    id: string,
    replacement: Token,
): Token[] {
    return tokens.map((t) => (t.id === id ? replacement : t));
}
