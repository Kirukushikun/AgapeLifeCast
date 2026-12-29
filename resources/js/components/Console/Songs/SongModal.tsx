import { useForm } from '@inertiajs/react';
import { useState, useEffect, useMemo } from 'react';
import CustomSelect from '@/components/Console/Shared/CustomSelect';
import type { SongFolder, SlideData } from '@/pages/Console/Index';
import {
    SECTION_TYPES,
    autoSplit,
    deriveSlides,
    labelToType,
    placeMarker,
    plainText,
    removeToken,
    replaceToken,
    sectionLabels,
    textFromTokens,
    tokensFromSlides,
    tokensFromText,
    uid,
} from './lyricsModel';
import type { SectionType, Token } from './lyricsModel';

export interface EditSongData {
    id: number;
    title: string;
    author: string | null;
    folderId: number | null;
    slides: SlideData[];
}

interface Props {
    open: boolean;
    onClose: () => void;
    songFolders: SongFolder[];
    editData?: EditSongData;
}

interface LyricsResult {
    id: number;
    title: string;
    artist: string;
    album: string;
    duration: number | null;
    lyrics: string;
}

type Step = 'source' | 'editor';
type SourceTab = 'search' | 'paste';
/** What is being dragged/armed: a new marker from the palette, or an existing one. */
type Payload =
    | { kind: 'new-sec'; type: SectionType }
    | { kind: 'new-cut' }
    | { kind: 'move'; id: string };

const LINES_OPTIONS = [
    { value: '2', label: '2 lines per slide' },
    { value: '4', label: '4 lines per slide' },
    { value: '6', label: '6 lines per slide' },
    { value: '0', label: 'Whole stanza' },
];

/** Join class names, skipping falsy ones (keeps the formatter from mangling spaces). */
const cx = (...c: (string | false | null | undefined)[]) =>
    c.filter(Boolean).join(' ');

const fmtDuration = (s: number | null) =>
    s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '';

/** Mounted fresh every time it opens, so all state starts from the props. */
export default function SongModal(props: Props) {
    if (!props.open) {
        return null;
    }

    return <SongModalInner {...props} />;
}

function SongModalInner({ onClose, songFolders, editData }: Props) {
    const form = useForm({
        title: editData?.title ?? '',
        author: editData?.author ?? '',
        folder_id: editData
            ? (editData.folderId?.toString() ?? '')
            : (songFolders[0]?.id?.toString() ?? ''),
        theme_id: '',
        slides: [] as { label: string | null; content: string }[],
    });

    const [step, setStep] = useState<Step>(editData ? 'editor' : 'source');
    const [tab, setTab] = useState<SourceTab>(editData ? 'paste' : 'search');
    const [tokens, setTokens] = useState<Token[]>(() =>
        editData ? tokensFromSlides(editData.slides) : [],
    );
    const [view, setView] = useState<'arrange' | 'text'>('arrange');
    const [textDraft, setTextDraft] = useState('');
    const [pasteText, setPasteText] = useState('');
    const [linesPerSlide, setLinesPerSlide] = useState<string>(
        () => localStorage.getItem('lc-lines-per-slide') ?? '4',
    );
    const [noSlidesError, setNoSlidesError] = useState(false);

    // Search
    const [query, setQuery] = useState(
        editData ? `${editData.title} ${editData.author ?? ''}`.trim() : '',
    );
    const [results, setResults] = useState<LyricsResult[] | null>(null);
    const [searching, setSearching] = useState(false);
    const [searchError, setSearchError] = useState<string | null>(null);
    const [picked, setPicked] = useState<LyricsResult | null>(null);

    // Drag & drop / click-to-place
    const [dragging, setDragging] = useState<Payload | null>(null);
    const [armed, setArmed] = useState<Payload | null>(null);
    const [overGap, setOverGap] = useState<number | null>(null);
    const [menu, setMenu] = useState<{
        id: string;
        x: number;
        y: number;
    } | null>(null);

    useEffect(() => {
        localStorage.setItem('lc-lines-per-slide', linesPerSlide);
    }, [linesPerSlide]);

    // Close the marker menu on outside click
    useEffect(() => {
        if (!menu) {
            return;
        }

        const close = (e: MouseEvent) => {
            if (!(e.target as HTMLElement).closest('.lc-le-menu')) {
                setMenu(null);
            }
        };
        document.addEventListener('mousedown', close);

        return () => document.removeEventListener('mousedown', close);
    }, [menu]);

    // Esc cancels an armed marker
    useEffect(() => {
        if (!armed) {
            return;
        }

        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setArmed(null);
            }
        };
        window.addEventListener('keydown', onKey);

        return () => window.removeEventListener('keydown', onKey);
    }, [armed]);

    const slides = useMemo(() => deriveSlides(tokens), [tokens]);
    const labels = useMemo(() => sectionLabels(tokens), [tokens]);

    const isEdit = !!editData;
    const lines = Number(linesPerSlide) || null;

    // ── Source step ──

    const runSearch = async () => {
        const q = (query || `${form.data.title} ${form.data.author}`).trim();

        if (q.length < 2) {
            return;
        }

        setQuery(q);
        setSearching(true);
        setSearchError(null);
        setPicked(null);

        try {
            const res = await fetch(
                `/console/lyrics/search?q=${encodeURIComponent(q)}`,
                {
                    headers: { Accept: 'application/json' },
                    credentials: 'same-origin',
                },
            );
            const data = await res.json();

            if (!res.ok) {
                throw new Error(data?.error ?? 'Search failed.');
            }

            setResults(data.results);
            setPicked(data.results[0] ?? null);
        } catch (e) {
            setResults(null);
            setSearchError(e instanceof Error ? e.message : 'Search failed.');
        } finally {
            setSearching(false);
        }
    };

    const requireTitle = (fallback?: string) => {
        const title = form.data.title.trim() || fallback?.trim() || '';

        if (!title) {
            form.setError('title', 'Title is required');

            return false;
        }

        form.clearErrors('title');

        return true;
    };

    const applyResult = (r: LyricsResult) => {
        if (!requireTitle(r.title)) {
            return;
        }

        form.setData((d) => ({
            ...d,
            title: d.title.trim() || r.title,
            author: d.author.trim() || r.artist,
        }));
        setTokens(autoSplit(r.lyrics, lines));
        setView('arrange');
        setStep('editor');
    };

    const applyPaste = (split: boolean) => {
        if (!requireTitle()) {
            return;
        }

        setTokens(
            split ? autoSplit(pasteText, lines) : tokensFromText(pasteText),
        );
        setView('arrange');
        setStep('editor');
    };

    // ── Editor operations ──

    const hasMarkers = tokens.some((t) => t.k === 'sec' || t.k === 'cut');

    const reAutoSplit = () => {
        if (
            hasMarkers &&
            !window.confirm(
                'Auto-split replaces your current sections and slices. Continue?',
            )
        ) {
            return;
        }

        setTokens(autoSplit(currentText(), lines));
    };

    const clearMarkers = () => {
        if (!window.confirm('Remove every section label and slice?')) {
            return;
        }

        setTokens(tokensFromText(currentText(true)));
    };

    /** The lyrics as text (from the text view if it is open). */
    const currentText = (withoutMarkers = true) => {
        const src = view === 'text' ? tokensFromText(textDraft) : tokens;

        return withoutMarkers ? plainText(src) : textFromTokens(src);
    };

    const switchView = (v: 'arrange' | 'text') => {
        if (v === view) {
            return;
        }

        if (v === 'text') {
            setTextDraft(textFromTokens(tokens));
        } else {
            setTokens(tokensFromText(textDraft));
        }

        setView(v);
        setMenu(null);
        setArmed(null);
    };

    const markerFor = (p: Payload): Token | null => {
        if (p.kind === 'new-sec') {
            return { id: uid(), k: 'sec', type: p.type };
        }

        if (p.kind === 'new-cut') {
            return { id: uid(), k: 'cut' };
        }

        return tokens.find((t) => t.id === p.id) ?? null;
    };

    const dropAt = (at: number, p: Payload | null) => {
        if (!p) {
            return;
        }

        const marker = markerFor(p);

        if (marker) {
            setTokens((prev) => placeMarker(prev, at, marker));
        }
    };

    const startDrag = (e: React.DragEvent, p: Payload) => {
        e.dataTransfer.setData('text/plain', 'lc-marker');
        e.dataTransfer.effectAllowed = 'move';
        // Let the browser grab the drag image before re-rendering
        requestAnimationFrame(() => setDragging(p));
        setMenu(null);
        setArmed(null);
    };

    const endDrag = () => {
        setDragging(null);
        setOverGap(null);
    };

    const handleSubmit = () => {
        let finalTokens = tokens;

        if (view === 'text') {
            finalTokens = tokensFromText(textDraft);
            setTokens(finalTokens);
        }

        const out = deriveSlides(finalTokens).map((s) => ({
            label: s.label,
            content: s.content,
        }));

        if (out.length === 0) {
            setNoSlidesError(true);

            return;
        }

        if (!form.data.title.trim()) {
            form.setError('title', 'Title is required');

            return;
        }

        setNoSlidesError(false);
        form.transform((data) => ({ ...data, slides: out }));

        if (editData) {
            form.patch(`/console/songs/${editData.id}`, {
                onSuccess: handleClose,
            });
        } else {
            form.post('/console/songs', { onSuccess: handleClose });
        }
    };

    const handleClose = () => {
        form.reset();
        onClose();
    };

    // ── Rendering helpers ──

    const menuToken = menu ? tokens.find((t) => t.id === menu.id) : undefined;
    const draggedLabel = (p: Payload | null) =>
        !p
            ? ''
            : p.kind === 'new-sec'
              ? SECTION_TYPES[p.type].name
              : p.kind === 'new-cut'
                ? 'Slice'
                : (() => {
                      const t = tokens.find((x) => x.id === p.id);

                      return t?.k === 'sec'
                          ? (labels.get(t.id) ?? '')
                          : 'Slice';
                  })();
    const draggedIsCut =
        dragging?.kind === 'new-cut' ||
        (dragging?.kind === 'move' &&
            tokens.find((t) => t.id === dragging.id)?.k === 'cut');

    /** Props that make an element a drop target meaning "insert before token `at`". */
    const dropTarget = (at: number) => ({
        onDragOver: (e: React.DragEvent) => {
            if (!dragging) {
                return;
            }

            e.preventDefault();
            e.stopPropagation();

            if (overGap !== at) {
                setOverGap(at);
            }
        },
        onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            dropAt(at, dragging);
            endDrag();
        },
        onClick: (e: React.MouseEvent) => {
            if (armed) {
                e.stopPropagation();
                dropAt(at, armed);
                setArmed(null);
            }
        },
    });

    /** Dashed line showing where the dragged label/slice will split the lyrics. */
    const dropPreview = (at: number) => (
        <div
            key={`preview-${at}`}
            className={cx('lc-le-drop-preview', draggedIsCut && 'cut')}
            {...dropTarget(at)}
        >
            <span>
                {draggedIsCut
                    ? '✂ Slice here'
                    : `${draggedLabel(dragging)} starts here`}
            </span>
        </div>
    );

    /** One block per marker: header (label or slice divider) and its lines. */
    const renderCanvas = () => {
        type Line = { words: { t: Token; i: number }[]; end: number };
        type Block = { marker: Token | null; at: number; lines: Line[] };

        const blocks: Block[] = [
            { marker: null, at: 0, lines: [{ words: [], end: 0 }] },
        ];

        tokens.forEach((t, i) => {
            const block = blocks[blocks.length - 1];
            const line = block.lines[block.lines.length - 1];

            if (t.k === 'w') {
                line.words.push({ t, i });
                line.end = i + 1;
            } else if (t.k === 'br') {
                line.end = i + 1;
                block.lines.push({ words: [], end: i + 1 });
            } else {
                blocks.push({
                    marker: t,
                    at: i + 1,
                    lines: [{ words: [], end: i + 1 }],
                });
            }
        });

        let slideNo = 0;
        const showPreview = dragging !== null && overGap !== null;
        const out: React.ReactNode[] = [];

        blocks.forEach((block, bi) => {
            // Trim empty lines at the start/end of a block; keep one blank line inside for stanza spacing
            let lines = block.lines;

            while (lines.length && lines[0].words.length === 0) {
                lines = lines.slice(1);
            }

            while (lines.length && lines[lines.length - 1].words.length === 0) {
                lines = lines.slice(0, -1);
            }

            const hasWords = lines.some((l) => l.words.length > 0);
            const t = block.marker;

            if (hasWords) {
                slideNo++;
            }

            if (t) {
                const isSec = t.k === 'sec';
                out.push(
                    <div
                        key={t.id}
                        className={cx(
                            'lc-le-block-head',
                            !isSec && 'cut',
                            dragging?.kind === 'move' &&
                                dragging.id === t.id &&
                                'dragging',
                        )}
                    >
                        <span
                            draggable
                            className={cx(
                                'lc-le-marker',
                                isSec ? `lc-ib-${t.type}` : 'lc-le-cut',
                            )}
                            title={
                                isSec
                                    ? 'Drag to move · click to change'
                                    : 'Slice — drag to move · click to remove'
                            }
                            onDragStart={(e) =>
                                startDrag(e, { kind: 'move', id: t.id })
                            }
                            onDragEnd={endDrag}
                            onClick={(e) => {
                                const r = (
                                    e.currentTarget as HTMLElement
                                ).getBoundingClientRect();
                                setMenu({
                                    id: t.id,
                                    x: r.left,
                                    y: r.bottom + 4,
                                });
                            }}
                        >
                            {isSec ? labels.get(t.id) : '✂ Sliced'}
                        </span>
                        {hasWords && (
                            <span className="lc-le-slide-no">
                                Slide {slideNo}
                            </span>
                        )}
                    </div>,
                );
            } else if (
                hasWords &&
                tokens.some((x) => x.k === 'sec' || x.k === 'cut')
            ) {
                out.push(
                    <div key="head-none" className="lc-le-block-head none">
                        <span className="lc-le-nolabel">No label</span>
                        <span className="lc-le-slide-no">Slide {slideNo}</span>
                    </div>,
                );
            }

            lines.forEach((line, li) => {
                if (line.words.length === 0) {
                    out.push(
                        <div key={`b${bi}-${li}`} className="lc-le-blank" />,
                    );

                    return;
                }

                // Split the line where the preview goes (mid-line drop)
                const parts: { t: Token; i: number }[][] = [[]];
                line.words.forEach((w, wi) => {
                    if (showPreview && overGap === w.i && wi > 0) {
                        parts.push([]);
                    }

                    parts[parts.length - 1].push(w);
                });

                parts.forEach((words, pi) => {
                    const first = words[0];

                    if (showPreview && overGap === first.i) {
                        out.push(dropPreview(first.i));
                    }

                    out.push(
                        <div
                            key={`l${bi}-${li}-${pi}`}
                            className="lc-le-line"
                            // Hovering the empty end of a line targets the start of the next line
                            {...dropTarget(
                                pi === parts.length - 1
                                    ? line.end
                                    : words[words.length - 1].i + 1,
                            )}
                        >
                            {words.map((w) => (
                                <span
                                    key={w.t.id}
                                    className={cx(
                                        'lc-le-word',
                                        armed && 'armed',
                                    )}
                                    {...dropTarget(w.i)}
                                >
                                    {(w.t as { text: string }).text}
                                </span>
                            ))}
                        </div>,
                    );
                });
            });
        });

        if (showPreview && overGap === tokens.length) {
            out.push(dropPreview(tokens.length));
        }

        out.push(
            <div
                key="tail"
                className="lc-le-tail"
                {...dropTarget(tokens.length)}
            />,
        );

        return out;
    };

    // ── Markup ──

    return (
        <div
            className="lc-modal-backdrop"
            onClick={step === 'source' ? handleClose : undefined}
        >
            <div
                className={cx(
                    'lc-modal lc-modal-song',
                    (step === 'editor' || (tab === 'search' && results)) &&
                        'lc-modal-song-wide',
                )}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="lc-modal-header">
                    {step === 'editor' ? (
                        <div className="lc-modal-editor-heading">
                            <span className="lc-modal-editor-label">
                                Lyrics Editor
                            </span>
                            <span className="lc-modal-editor-song-name">
                                {form.data.title}
                                {form.data.author ? (
                                    <span className="lc-le-author">
                                        {' '}
                                        · {form.data.author}
                                    </span>
                                ) : null}
                            </span>
                        </div>
                    ) : (
                        <span>{isEdit ? 'Edit Song' : 'New Song'}</span>
                    )}
                    <button className="lc-modal-close" onClick={handleClose}>
                        ✕
                    </button>
                </div>

                {/* ── Step 1: details + lyrics source ── */}
                {step === 'source' && (
                    <div className="lc-modal-body lc-le-source">
                        <div className="lc-form-cols">
                            <div className="lc-form-row">
                                <label className="lc-modal-label">
                                    Title *
                                </label>
                                <input
                                    className={cx(
                                        'lc-modal-input',
                                        form.errors.title && 'error',
                                    )}
                                    type="text"
                                    placeholder="e.g. Amazing Grace"
                                    autoFocus
                                    value={form.data.title}
                                    onChange={(e) =>
                                        form.setData('title', e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                        if (
                                            e.key === 'Enter' &&
                                            tab === 'search'
                                        ) {
                                            e.preventDefault();
                                            runSearch();
                                        }
                                    }}
                                />
                                {form.errors.title && (
                                    <span className="lc-modal-error">
                                        {form.errors.title}
                                    </span>
                                )}
                            </div>
                            <div className="lc-form-row">
                                <label className="lc-modal-label">
                                    Artist / Author
                                </label>
                                <input
                                    className="lc-modal-input"
                                    type="text"
                                    placeholder="e.g. Chris Tomlin"
                                    value={form.data.author}
                                    onChange={(e) =>
                                        form.setData('author', e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                        if (
                                            e.key === 'Enter' &&
                                            tab === 'search'
                                        ) {
                                            e.preventDefault();
                                            runSearch();
                                        }
                                    }}
                                />
                            </div>
                            <div className="lc-form-row">
                                <label className="lc-modal-label">Folder</label>
                                <CustomSelect
                                    value={form.data.folder_id}
                                    onChange={(v) =>
                                        form.setData('folder_id', v)
                                    }
                                    placeholder="— No folder —"
                                    options={songFolders.map((f) => ({
                                        value: String(f.id),
                                        label: f.name,
                                    }))}
                                />
                            </div>
                        </div>

                        <div className="lc-le-tabs">
                            <button
                                type="button"
                                className={tab === 'search' ? 'active' : ''}
                                onClick={() => setTab('search')}
                            >
                                🔎 Search online
                            </button>
                            <button
                                type="button"
                                className={tab === 'paste' ? 'active' : ''}
                                onClick={() => setTab('paste')}
                            >
                                📋 Paste lyrics
                            </button>
                        </div>

                        {tab === 'search' && (
                            <div className="lc-le-search">
                                <div className="lc-le-search-bar">
                                    <input
                                        className="lc-modal-input"
                                        type="text"
                                        placeholder="Song title, artist… (leave empty to use the fields above)"
                                        value={query}
                                        onChange={(e) =>
                                            setQuery(e.target.value)
                                        }
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                runSearch();
                                            }
                                        }}
                                    />
                                    <button
                                        type="button"
                                        className="lc-modal-btn primary"
                                        onClick={runSearch}
                                        disabled={searching}
                                    >
                                        {searching ? 'Searching…' : 'Search'}
                                    </button>
                                </div>

                                {searchError && (
                                    <div className="lc-modal-error">
                                        {searchError}
                                    </div>
                                )}
                                {results && results.length === 0 && (
                                    <div className="lc-le-empty">
                                        No lyrics found. Try different words, or
                                        paste the lyrics instead.
                                    </div>
                                )}

                                {results && results.length > 0 && (
                                    <div className="lc-le-results">
                                        <div className="lc-le-result-list">
                                            {results.map((r) => (
                                                <button
                                                    key={r.id}
                                                    type="button"
                                                    className={cx(
                                                        'lc-le-result',
                                                        picked?.id === r.id &&
                                                            'active',
                                                    )}
                                                    onClick={() => setPicked(r)}
                                                    onDoubleClick={() =>
                                                        applyResult(r)
                                                    }
                                                >
                                                    <span className="lc-le-result-title">
                                                        {r.title}
                                                    </span>
                                                    <span className="lc-le-result-artist">
                                                        {r.artist}
                                                    </span>
                                                    <span className="lc-le-result-meta">
                                                        {[
                                                            r.album,
                                                            fmtDuration(
                                                                r.duration,
                                                            ),
                                                        ]
                                                            .filter(Boolean)
                                                            .join(' · ')}
                                                    </span>
                                                </button>
                                            ))}
                                        </div>
                                        <div className="lc-le-result-preview">
                                            {picked ? (
                                                <>
                                                    <div className="lc-le-preview-head">
                                                        <div>
                                                            <strong>
                                                                {picked.title}
                                                            </strong>
                                                            <span>
                                                                {picked.artist}
                                                            </span>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            className="lc-modal-btn primary"
                                                            onClick={() =>
                                                                applyResult(
                                                                    picked,
                                                                )
                                                            }
                                                        >
                                                            Use these lyrics →
                                                        </button>
                                                    </div>
                                                    <pre className="lc-le-preview-text">
                                                        {picked.lyrics}
                                                    </pre>
                                                </>
                                            ) : (
                                                <div className="lc-le-empty">
                                                    Select a result to preview
                                                    it.
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                                <p className="lc-le-note">
                                    Lyrics come from LRCLIB, a free community
                                    database. Check them before use; projecting
                                    lyrics in a service is covered by your
                                    church's CCLI licence.
                                </p>
                            </div>
                        )}

                        {tab === 'paste' && (
                            <div className="lc-le-paste">
                                <textarea
                                    className="lc-modal-input lc-le-paste-area"
                                    placeholder={
                                        'Paste the full lyrics here.\nLeave a blank line between stanzas so they can be split automatically.'
                                    }
                                    value={pasteText}
                                    onChange={(e) =>
                                        setPasteText(e.target.value)
                                    }
                                />
                                <div className="lc-le-paste-actions">
                                    <CustomSelect
                                        value={linesPerSlide}
                                        onChange={setLinesPerSlide}
                                        options={LINES_OPTIONS}
                                    />
                                    <span className="lc-le-spacer" />
                                    <button
                                        type="button"
                                        className="lc-modal-btn"
                                        disabled={!pasteText.trim()}
                                        onClick={() => applyPaste(false)}
                                    >
                                        Continue without splitting
                                    </button>
                                    <button
                                        type="button"
                                        className="lc-modal-btn primary"
                                        disabled={!pasteText.trim()}
                                        onClick={() => applyPaste(true)}
                                    >
                                        Auto-split &amp; continue →
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* ── Step 2: editor ── */}
                {step === 'editor' && (
                    <div className="lc-song-editor-body">
                        <div className="lc-le-toolbar">
                            <div className="lc-le-palette">
                                {(
                                    Object.keys(SECTION_TYPES) as SectionType[]
                                ).map((type) => (
                                    <span
                                        key={type}
                                        draggable={view === 'arrange'}
                                        className={cx(
                                            'lc-le-chip',
                                            `lc-ib-${type}`,
                                            armed?.kind === 'new-sec' &&
                                                armed.type === type &&
                                                'armed',
                                        )}
                                        title="Drag between lines or words — or click, then click a word"
                                        onDragStart={(e) =>
                                            startDrag(e, {
                                                kind: 'new-sec',
                                                type,
                                            })
                                        }
                                        onDragEnd={endDrag}
                                        onClick={() =>
                                            view === 'arrange' &&
                                            setArmed((a) =>
                                                a?.kind === 'new-sec' &&
                                                a.type === type
                                                    ? null
                                                    : { kind: 'new-sec', type },
                                            )
                                        }
                                    >
                                        {SECTION_TYPES[type].name}
                                    </span>
                                ))}
                                <span
                                    draggable={view === 'arrange'}
                                    className={cx(
                                        'lc-le-chip lc-le-chip-cut',
                                        armed?.kind === 'new-cut' && 'armed',
                                    )}
                                    title="Slice: start a new slide here, keeping the same label"
                                    onDragStart={(e) =>
                                        startDrag(e, { kind: 'new-cut' })
                                    }
                                    onDragEnd={endDrag}
                                    onClick={() =>
                                        view === 'arrange' &&
                                        setArmed((a) =>
                                            a?.kind === 'new-cut'
                                                ? null
                                                : { kind: 'new-cut' },
                                        )
                                    }
                                >
                                    ✂ Slice
                                </span>

                                {dragging?.kind === 'move' && (
                                    <span
                                        className={cx(
                                            'lc-le-trash',
                                            overGap === -1 && 'over',
                                        )}
                                        onDragOver={(e) => {
                                            e.preventDefault();
                                            setOverGap(-1);
                                        }}
                                        onDragLeave={() => setOverGap(null)}
                                        onDrop={(e) => {
                                            e.preventDefault();
                                            const p = dragging;

                                            if (p?.kind === 'move') {
                                                setTokens((prev) =>
                                                    removeToken(prev, p.id),
                                                );
                                            }

                                            endDrag();
                                        }}
                                    >
                                        🗑 Drop to remove
                                    </span>
                                )}
                            </div>

                            <div className="lc-le-tools">
                                <div className="lc-le-seg">
                                    <button
                                        type="button"
                                        className={
                                            view === 'arrange' ? 'active' : ''
                                        }
                                        onClick={() => switchView('arrange')}
                                    >
                                        Arrange
                                    </button>
                                    <button
                                        type="button"
                                        className={
                                            view === 'text' ? 'active' : ''
                                        }
                                        onClick={() => switchView('text')}
                                    >
                                        Edit text
                                    </button>
                                </div>
                                <CustomSelect
                                    value={linesPerSlide}
                                    onChange={setLinesPerSlide}
                                    options={LINES_OPTIONS}
                                />
                                <button
                                    type="button"
                                    className="lc-modal-btn"
                                    onClick={reAutoSplit}
                                >
                                    ⚡ Auto-split
                                </button>
                                <button
                                    type="button"
                                    className="lc-modal-btn"
                                    onClick={clearMarkers}
                                    disabled={!hasMarkers}
                                >
                                    Clear labels
                                </button>
                            </div>
                        </div>

                        <p className="lc-song-editor-instruct">
                            {view === 'arrange'
                                ? armed
                                    ? 'Click a word to place it before that word (Esc to cancel).'
                                    : 'Drag a label or ✂ Slice between lines or words. A label starts a new section; a slice starts a new slide with the same label. Drag a marker to move it, click it to change it.'
                                : 'Edit the words freely. Put [Chorus], [Verse], [Bridge]… on their own line or before a word to start a section, and // to slice.'}
                        </p>

                        <div className="lc-le-main">
                            {view === 'arrange' ? (
                                <div
                                    className={cx(
                                        'lc-le-canvas',
                                        noSlidesError && 'error',
                                        armed && 'armed',
                                    )}
                                >
                                    {tokens.some((t) => t.k === 'w') ? (
                                        renderCanvas()
                                    ) : (
                                        <div className="lc-le-empty">
                                            No lyrics yet. Switch to “Edit text”
                                            to type or paste them.
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <textarea
                                    className="lc-modal-input lc-le-textarea"
                                    spellCheck={false}
                                    value={textDraft}
                                    onChange={(e) =>
                                        setTextDraft(e.target.value)
                                    }
                                    autoFocus
                                />
                            )}

                            <aside className="lc-le-slides">
                                <div className="lc-le-slides-head">
                                    Slides{' '}
                                    <span>
                                        {
                                            (view === 'text'
                                                ? deriveSlides(
                                                      tokensFromText(textDraft),
                                                  )
                                                : slides
                                            ).length
                                        }
                                    </span>
                                </div>
                                <div className="lc-le-slides-list">
                                    {(view === 'text'
                                        ? deriveSlides(
                                              tokensFromText(textDraft),
                                          )
                                        : slides
                                    ).map((s, i) => (
                                        <div key={i} className="lc-le-slide">
                                            <div className="lc-le-slide-head">
                                                <span className="lc-le-slide-num">
                                                    {i + 1}
                                                </span>
                                                {s.label ? (
                                                    <span
                                                        className={`lc-inline-badge lc-ib-${s.type ?? labelToType(s.label) ?? 'verse'}`}
                                                    >
                                                        {s.label}
                                                    </span>
                                                ) : (
                                                    <span className="lc-le-nolabel">
                                                        No label
                                                    </span>
                                                )}
                                            </div>
                                            <div className="lc-le-slide-text">
                                                {s.content}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </aside>
                        </div>

                        {noSlidesError && (
                            <span className="lc-modal-error">
                                Add some lyrics before saving.
                            </span>
                        )}
                    </div>
                )}

                {/* Marker menu */}
                {menu && menuToken && (
                    <div
                        className="lc-le-menu lc-retag-menu"
                        style={{ left: menu.x, top: menu.y }}
                    >
                        {menuToken.k === 'sec' &&
                            (Object.keys(SECTION_TYPES) as SectionType[]).map(
                                (type) => (
                                    <button
                                        key={type}
                                        className={`lc-retag-menu-btn lc-retag-btn-${type}`}
                                        onMouseDown={(e) => {
                                            e.preventDefault();
                                            setTokens((prev) =>
                                                replaceToken(
                                                    prev,
                                                    menuToken.id,
                                                    {
                                                        id: menuToken.id,
                                                        k: 'sec',
                                                        type,
                                                    },
                                                ),
                                            );
                                            setMenu(null);
                                        }}
                                    >
                                        {SECTION_TYPES[type].name}
                                    </button>
                                ),
                            )}
                        {menuToken.k === 'sec' && (
                            <button
                                className="lc-retag-menu-btn"
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    const name = window.prompt(
                                        'Custom label (e.g. Ending, Vamp):',
                                        labels.get(menuToken.id) ?? '',
                                    );

                                    if (name?.trim()) {
                                        setTokens((prev) =>
                                            replaceToken(prev, menuToken.id, {
                                                id: menuToken.id,
                                                k: 'sec',
                                                type:
                                                    labelToType(name) ??
                                                    'verse',
                                                custom: labelToType(name)
                                                    ? undefined
                                                    : name.trim(),
                                            }),
                                        );
                                    }

                                    setMenu(null);
                                }}
                            >
                                Custom…
                            </button>
                        )}
                        {menuToken.k === 'sec' && (
                            <div className="lc-retag-menu-sep" />
                        )}
                        <button
                            className="lc-retag-menu-btn lc-retag-btn-remove"
                            onMouseDown={(e) => {
                                e.preventDefault();
                                setTokens((prev) =>
                                    removeToken(prev, menuToken.id),
                                );
                                setMenu(null);
                            }}
                        >
                            {menuToken.k === 'cut'
                                ? 'Remove slice'
                                : 'Remove label'}
                        </button>
                    </div>
                )}

                <div className="lc-modal-footer">
                    {step === 'source' ? (
                        <>
                            <button
                                type="button"
                                className="lc-modal-btn"
                                onClick={handleClose}
                            >
                                Cancel
                            </button>
                            {isEdit && (
                                <button
                                    type="button"
                                    className="lc-modal-btn primary"
                                    onClick={() => setStep('editor')}
                                >
                                    Back to editor →
                                </button>
                            )}
                        </>
                    ) : (
                        <>
                            <button
                                type="button"
                                className="lc-modal-btn"
                                onClick={() => {
                                    if (view === 'text') {
                                        setTokens(tokensFromText(textDraft));
                                    }

                                    setPasteText(currentText(false));
                                    setTab('paste');
                                    setStep('source');
                                }}
                            >
                                ← {isEdit ? 'Details / replace lyrics' : 'Back'}
                            </button>
                            <span className="lc-le-spacer" />
                            <span className="lc-le-count">
                                {slides.length} slide
                                {slides.length === 1 ? '' : 's'}
                            </span>
                            <button
                                type="button"
                                className="lc-modal-btn primary"
                                disabled={form.processing}
                                onClick={handleSubmit}
                            >
                                {form.processing
                                    ? 'Saving…'
                                    : isEdit
                                      ? 'Update Song'
                                      : 'Save Song'}
                            </button>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
