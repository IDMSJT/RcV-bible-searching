import { resetTips } from '@/lib/tips'
import { Check, ChevronDown } from 'lucide-react'
import { Slider as SliderPrimitive } from '@base-ui/react/slider'
import { useBibleEn } from '@/data/loadBible'
import { lastChapter } from '@/lib/lastChapter'
import { useLocalStorage } from '@/lib/useLocalStorage'
import type { Script } from '@/lib/zhScript'
import { trackFontSize, trackSetting } from '@/lib/analytics'
import { cn } from '@/lib/utils'
import {
  CITE_FORMATS,
  CITE_POSITIONS,
  COPY_LANGS,
  DEFAULT_CITE_FORMAT,
  DEFAULT_CITE_POSITION,
  DEFAULT_CITE_TEMPLATE,
  DEFAULT_COPY_LANG,
  formatCitation,
  type CiteFormat,
  type CitePosition,
  type CopyLang,
} from '@/lib/cite'
import { Textarea } from '@/components/ui/textarea'

type Theme = 'light' | 'dark' | 'system'

const HEADER_CLS =
  'sticky top-0 z-10 flex h-[var(--header-h)] shrink-0 items-center justify-center border-b border-border bg-muted/80 px-4 text-base font-medium backdrop-blur md:h-9 md:justify-between md:text-xs md:font-semibold'

/** Change a setting and report it. In the handlers, not an effect on the value:
 * this panel is rendered twice (phone + desktop), and an effect would report
 * every change twice. */
function change<T extends string | number | boolean>(name: string, set: (v: T) => void, value: T) {
  set(value)
  trackSetting(name, value)
}

// All settings state lives here. The values themselves are picked up by other
// consumers (ChapterView, ReadingPreferences, …) via useLocalStorage on the
// same keys, so moving the state out of the root doesn't change behavior.
export function SettingsPanel({ onShowChangelog }: { onShowChangelog?: () => void }) {
  const [theme, setTheme] = useLocalStorage<Theme>('rcv/theme', 'system')
  const [showOutline, setShowOutline] = useLocalStorage('rcv/show-outline', true)
  const [showEnglish, setShowEnglish] = useLocalStorage('rcv/show-english', false)
  const [showNotes, setShowNotes] = useLocalStorage('rcv/show-notes', true)
  const [showRefs, setShowRefs] = useLocalStorage('rcv/show-crossrefs', true)
  const [fontSize, setFontSize] = useLocalStorage('rcv/font-size', 16)
  const [script, setScript] = useLocalStorage<Script>('rcv/script', 'hant')
  const [citeFormat, setCiteFormat] = useLocalStorage<CiteFormat>('rcv/cite-format', DEFAULT_CITE_FORMAT)
  const [citePosition, setCitePosition] = useLocalStorage<CitePosition>('rcv/cite-position', DEFAULT_CITE_POSITION)
  const [citeTemplate, setCiteTemplate] = useLocalStorage('rcv/cite-template', DEFAULT_CITE_TEMPLATE)
  const [copyLang, setCopyLang] = useLocalStorage<CopyLang>('rcv/copy-lang', DEFAULT_COPY_LANG)
  // With 顯示英文 off, 英文/中英文 can't apply, so the *shown* selection follows the
  // effective language (中文); the stored copyLang is kept for when English comes
  // back on.
  const effCopyLang: CopyLang = showEnglish ? copyLang : 'zh'
  // The English text is fetched on demand, so switching this on for the first
  // time leaves the reading view Chinese-only for a moment. Say so on the row
  // that asked for it, until the book being read has it. Subscribing here doesn't
  // refetch: the loader is shared with the readers.
  const { data: bibleEn, error: enError } = useBibleEn(showEnglish ? lastChapter().bookNo : null)
  const enLoading = showEnglish && !bibleEn && !enError

  return (
    <>
      <h2 className={HEADER_CLS}><span>設定</span></h2>
      <div className="flex flex-col divide-y divide-border">
        <SettingRow label="顯示綱目" onClick={() => change('show_outline', setShowOutline, !showOutline)}>
          <Switch on={showOutline} />
        </SettingRow>
        <SettingRow
          label={
            <>
              顯示英文
              {enLoading && <span className="ml-2 text-muted-foreground">載入中</span>}
            </>
          }
          onClick={() => change('show_english', setShowEnglish, !showEnglish)}
        >
          <Switch on={showEnglish} />
        </SettingRow>
        <SettingRow label="顯示註釋" onClick={() => change('show_notes', setShowNotes, !showNotes)}>
          <Switch on={showNotes} />
        </SettingRow>
        <SettingRow label="顯示串珠" onClick={() => change('show_crossrefs', setShowRefs, !showRefs)}>
          <Switch on={showRefs} />
        </SettingRow>
        <SettingRow label={`字體大小　${fontSize}px`} stack>
          <FontSizeSlider value={fontSize} min={13} max={24} onChange={(v) => {
            setFontSize(v)
            trackFontSize(v)
          }} />
          {/* The slider moves a number; this shows what the number does, in the
           * reading page's own type (serif, scripture colour, its line height). */}
          <p
            className="mt-1 rounded-lg bg-muted/40 px-3 py-2.5 font-serif font-normal leading-[1.75] text-scripture"
            style={{ fontSize: `${fontSize}px` }}
          >
            神愛世人，甚至將祂的獨生子賜給他們，叫一切信入祂的，不至滅亡，反得永遠的生命。
          </p>
        </SettingRow>
        <SettingRow label="主題" stack>
          <div className="grid grid-cols-3 gap-3 pt-1">
            <ThemeSwatch active={theme === 'light'} onClick={() => change('theme', setTheme, 'light')} variant="light" label="淺色" />
            <ThemeSwatch active={theme === 'dark'} onClick={() => change('theme', setTheme, 'dark')} variant="dark" label="深色" />
            <ThemeSwatch active={theme === 'system'} onClick={() => change('theme', setTheme, 'system')} variant="system" label="系統" />
          </div>
        </SettingRow>
        <SettingRow label="繁體 / 簡體">
          {/* appearance-none + a drawn-in chevron, same as the 範圍 menu in search:
           * the native arrow is OS-drawn and ignores our dark-mode colours. */}
          <div className="relative">
            <select
              value={script}
              onChange={(e) => change('script', setScript, e.target.value as Script)}
              className="h-9 appearance-none rounded-lg bg-secondary py-0 pr-9 pl-3 text-base font-medium text-secondary-foreground md:text-sm"
            >
              <option value="hant">繁體</option>
              <option value="hans">简体</option>
            </select>
            <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-secondary-foreground" />
          </div>
        </SettingRow>
        <SettingRow label="複製格式" stack>
          {/* Block flow, not flex — each section below owns a `mt-3` lead-in
           * instead of a parent `gap-3`. The 自訂 template box's own `mt-3`
           * only applies while it's open (see below): a `display:grid` box
           * establishes its own formatting context, so margins don't reliably
           * collapse through it the way they would through a plain empty
           * `<div>` — closed, it must carry no margin of its own, leaving the
           * cite-format list's `mt-3` as the only gap. */}
          <div className="pt-1">
            {/* 語言 — when 顯示英文 is off, only 英文 / 中英文 are disabled (they
             * need the English text); 中文 stays selectable. */}
            <div className="grid grid-cols-3 gap-3">
              {COPY_LANGS.map((l) => (
                <button
                  key={l.value}
                  type="button"
                  disabled={!showEnglish && l.value !== 'zh'}
                  onClick={() => change('copy_lang', setCopyLang, l.value)}
                  className={cn(
                    // relative + an absolute check mark (below) instead of a
                    // flex row, so the check circle's reserved width can't
                    // force a short label like 經文在前 to wrap.
                    'relative rounded-lg px-3 py-2.5 text-left text-base transition-all duration-150 select-none active:scale-95 disabled:pointer-events-none disabled:opacity-40 md:py-2 md:text-sm',
                    effCopyLang === l.value
                      ? 'text-foreground ring-2 ring-primary'
                      : 'text-muted-foreground ring-1 ring-border hover:bg-muted/40',
                  )}
                >
                  <span>{l.label}</span>
                  {/* Always mounted (not conditionally rendered) so its
                   * appearance can transition in step with the ring — a
                   * mount/unmount pops instantly regardless of the button's
                   * own transition-all. */}
                  <span
                    className={cn(
                      'absolute top-1/2 right-3 flex size-5 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow transition-all duration-200',
                      effCopyLang === l.value ? 'scale-100 opacity-100' : 'scale-50 opacity-0',
                    )}
                  >
                    <Check className="size-3 [stroke-width:3]" />
                  </span>
                </button>
              ))}
            </div>
            {/* 經文 vs 標籤 order, plus 自訂 (a user-written {ref}/{text} template). */}
            <div className="mt-3 grid grid-cols-3 gap-3 border-t border-dashed border-border pt-3">
              {CITE_POSITIONS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => change('cite_position', setCitePosition, p.value)}
                  className={cn(
                    'relative rounded-lg px-3 py-2.5 text-left text-base transition-all duration-150 select-none active:scale-95 md:py-2 md:text-sm',
                    citePosition === p.value
                      ? 'text-foreground ring-2 ring-primary'
                      : 'text-muted-foreground ring-1 ring-border hover:bg-muted/40',
                  )}
                >
                  <span>{p.label}</span>
                  <span
                    className={cn(
                      'absolute top-1/2 right-3 flex size-5 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow transition-all duration-200',
                      citePosition === p.value ? 'scale-100 opacity-100' : 'scale-50 opacity-0',
                    )}
                  >
                    <Check className="size-3 [stroke-width:3]" />
                  </span>
                </button>
              ))}
            </div>
            {/* The 自訂 template box, height-animated open/closed. A single-line
             * input. Starts one line tall and grows with real Enter presses
             * (`field-sizing-content` on Textarea). `min-h-0` on the grid
             * item is required for the 0fr row to actually collapse — a grid
             * item's default auto-min-size is its content size, which would
             * otherwise keep a sliver of height (and clip content slightly
             * when open) no matter what the row track is set to. */}
            <div
              className={cn(
                'grid transition-[grid-template-rows,margin-top] duration-200 ease-out',
                citePosition === 'custom' ? 'mt-3 grid-rows-[1fr]' : 'mt-0 grid-rows-[0fr]',
              )}
            >
              {/* -mx-1 px-1: the clipping box needs room for the Textarea's
               * focus ring (a box-shadow a few px past its border), which a
               * flush overflow-hidden boundary clips off. The padding gives
               * the ring that room; the matching negative margin cancels it
               * back out so the content still lines up with its siblings. */}
              <div className="-mx-1 min-h-0 overflow-hidden px-1">
                <div className="flex flex-col gap-2 border-t border-dashed border-border pt-3">
                  <Textarea
                    value={citeTemplate}
                    onChange={(e) => setCiteTemplate(e.target.value)}
                    rows={1}
                    placeholder={DEFAULT_CITE_TEMPLATE}
                    className="min-h-10 resize-none"
                  />
                  <p className="pb-1 text-xs text-muted-foreground">
                    可用 <code className="rounded bg-muted px-1 py-0.5">{'{ref}'}</code> 和{' '}
                    <code className="rounded bg-muted px-1 py-0.5">{'{text}'}</code>，其餘文字 (含換行) 照打。
                  </p>
                </div>
              </div>
            </div>
            {/* dashed divider, then the cite-format options. Their preview
             * either flips 『經文』 to match the position above, or — in 自訂
             * — shows the actual template applied, so a keystroke in the
             * input above shows up here immediately. */}
            <div className="mt-3 flex flex-col gap-3 border-t border-dashed border-border pt-3">
              {CITE_FORMATS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => change('cite_format', setCiteFormat, f.value)}
                  className={cn(
                    'relative rounded-lg px-3 py-2.5 text-left text-base transition-all duration-150 select-none active:scale-[0.98] md:py-2 md:text-sm',
                    citeFormat === f.value
                      ? 'text-foreground ring-2 ring-primary'
                      : 'text-muted-foreground ring-1 ring-border hover:bg-muted/40',
                  )}
                >
                  <span className="whitespace-pre-wrap">
                    {citePosition === 'custom' ? (
                      // An empty line (including a bare trailing `\n`, nothing
                      // typed after it yet) still needs to render as a line —
                      // a <br> with truly nothing following it doesn't
                      // reliably claim a line box, so a bare empty string
                      // after it renders no visible height either. A
                      // non-breaking space gives that line real content.
                      formatCitation(f.example, '經文', 'custom', ['', ''], '', citeTemplate)
                        .split('\n')
                        .flatMap((line, i) => (i === 0 ? [line || ' '] : [<br key={i} />, line || ' ']))
                    ) : (
                      <>
                        {/* 『經文』 goes before or after the ref by position. The
                         * leading form gets -ml so the full-width 『 (which sits
                         * in the right half of its em box) lines up with the
                         * text edge. */}
                        {citePosition === 'text-first' && (
                          <span className="-ml-[0.5em] text-muted-foreground">『經文』</span>
                        )}
                        {f.example}
                        {citePosition === 'ref-first' && (
                          <span className="text-muted-foreground">『經文』</span>
                        )}
                      </>
                    )}
                  </span>
                  <span
                    className={cn(
                      'absolute top-1/2 right-3 flex size-5 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow transition-all duration-200',
                      citeFormat === f.value ? 'scale-100 opacity-100' : 'scale-50 opacity-0',
                    )}
                  >
                    <Check className="size-3 [stroke-width:3]" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </SettingRow>
      </div>
      <button
        type="button"
        onClick={resetTips}
        className="mt-auto px-4 pt-4 text-center text-xs text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
      >
        重新顯示使用說明
      </button>
      <p className="px-4 pt-2 text-center text-xs text-muted-foreground">
        本 App 使用 Google Analytics 統計匿名的使用情形
      </p>
      <button
        type="button"
        onClick={onShowChangelog}
        className="w-full shrink-0 px-4 pt-1 pb-4 text-center text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        v{__APP_VERSION__}
      </button>
    </>
  )
}

function SettingRow({
  label,
  children,
  stack,
  onClick,
  disabled,
}: {
  /** A node, not a string, so a row can hang a status on its label — 顯示英文
   * says 載入中… beside itself while the English text is on its way. */
  label: React.ReactNode
  children: React.ReactNode
  /** Stack label above children (for wider controls like the theme picker). */
  stack?: boolean
  /** When set, the whole row is the click target (for boolean switches). */
  onClick?: () => void
  /** Renders the row as a non-interactive, muted placeholder — used for
   * settings that are listed but not implemented yet. */
  disabled?: boolean
}) {
  const cls = cn(
    'gap-3 px-4 py-4 md:py-3',
    stack ? 'flex flex-col items-stretch' : 'flex items-center justify-between',
  )
  if (onClick || disabled) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={cn(
          cls,
          'w-full text-left transition-colors',
          disabled ? 'cursor-not-allowed opacity-50' : 'hover:bg-muted/40',
        )}
      >
        <span className="text-base text-foreground md:text-sm">{label}</span>
        {children}
      </button>
    )
  }
  return (
    <div className={cls}>
      <span className="text-base text-foreground md:text-sm">{label}</span>
      {children}
    </div>
  )
}

// Literal preview colours for each theme, hardcoded (not the CSS vars, which
// flip with the *current* theme) so every swatch always shows its own palette
// regardless of which theme is active — mirrors the app's real light/dark tokens.
type Palette = { frame: string; card: string; ink: string }
const SWATCH: Record<'light' | 'dark', Palette> = {
  light: { frame: 'oklch(0.93 0.018 84)', card: 'oklch(0.987 0.013 82.4)', ink: 'oklch(0.305 0.024 238.8)' },
  dark: { frame: 'oklch(0.34 0.032 249)', card: 'oklch(0.19 0.024 246)', ink: 'oklch(0.899 0.030 80.7)' },
}

/** One mini preview tile: a frame with a bottom-right "Aa" panel. */
function Preview({ palette }: { palette: Palette }) {
  return (
    <div className="absolute inset-0" style={{ background: palette.frame }}>
      <div
        className="absolute inset-y-[26%] inset-x-[26%] bottom-0 right-0 flex items-center rounded-tl-xl pl-[14%] font-bold"
        style={{ background: palette.card, color: palette.ink }}
      >
        Aa
      </div>
    </div>
  )
}

function ThemeSwatch({
  active,
  onClick,
  variant,
  label,
}: {
  active: boolean
  onClick: () => void
  variant: 'light' | 'dark' | 'system'
  label: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      className="group flex flex-col items-center gap-2 select-none focus:outline-none"
    >
      <span
        className={cn(
          'relative block aspect-[4/3] w-full overflow-hidden rounded-2xl text-base transition-[box-shadow,scale] duration-150 group-active:scale-95',
          active ? 'ring-2 ring-primary' : 'ring-1 ring-border',
        )}
      >
        {variant === 'system' ? (
          <span className="absolute inset-0 flex">
            <span className="relative block w-1/2 overflow-hidden">
              <Preview palette={SWATCH.dark} />
            </span>
            <span className="relative block w-1/2 overflow-hidden">
              <Preview palette={SWATCH.light} />
            </span>
          </span>
        ) : (
          <Preview palette={SWATCH[variant]} />
        )}
        {active && (
          <span className="absolute bottom-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow">
            <Check className="size-3 [stroke-width:3]" />
          </span>
        )}
      </span>
      <span className={cn('text-sm font-medium md:text-xs', active ? 'text-foreground' : 'text-muted-foreground')}>
        {label}
      </span>
    </button>
  )
}

/** iOS "Larger Text"-style reading-size control: a tick-marked track with a
 * white capsule thumb (no flanking A's, no card — just the slider). */
function FontSizeSlider({
  value,
  min,
  max,
  onChange,
}: {
  value: number
  min: number
  max: number
  onChange: (v: number) => void
}) {
  const ticks = max - min + 1
  return (
    <SliderPrimitive.Root
      value={[value]}
      min={min}
      max={max}
      step={1}
      thumbAlignment="edge"
      onValueChange={(v) => onChange(Array.isArray(v) ? v[0] : v)}
      // Dragging the thumb must not also drag the surrounding drawer shut.
      data-base-ui-swipe-ignore=""
      className="my-1.5 w-full"
    >
      {/* edge alignment: base-ui insets the thumb by its own width, so at the
       * ends the capsule's OUTER edge sits flush with the track end (never
       * overhanging or clipped). The thumb's centre therefore stops half a
       * thumb in — so the ticks are inset to match where the centre lands. */}
      <SliderPrimitive.Control className="relative flex w-full touch-none items-center py-2 select-none">
        <SliderPrimitive.Track className="relative h-1 w-full rounded-full bg-foreground/15">
          <SliderPrimitive.Indicator className="h-full rounded-full bg-primary" />
        </SliderPrimitive.Track>
        {/* Tick marks — one per reading size, inset by half the thumb width
         * (mobile w-9 → 4.5, desktop w-7 → 3.5) so the end ticks line up with
         * where the thumb centre stops under edge alignment. */}
        <div className="pointer-events-none absolute inset-x-4.5 flex items-center justify-between md:inset-x-3.5">
          {Array.from({ length: ticks }, (_, i) => (
            <span key={i} className="h-2 w-0.5 rounded-full bg-foreground/25" />
          ))}
        </div>
        <SliderPrimitive.Thumb className="block h-5 w-9 rounded-full bg-white shadow-md ring-1 ring-black/10 transition-[background-color,box-shadow] duration-150 select-none hover:ring-2 hover:ring-primary/40 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-hidden active:bg-white/50 data-[dragging]:bg-white/50 md:w-7" />
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

/** Presentational switch indicator — the surrounding SettingRow handles clicks
 * so the entire row is the toggle target (good for thumbs on mobile). */
function Switch({ on, disabled }: { on: boolean; disabled?: boolean }) {
  return (
    <span
      role="switch"
      aria-checked={on}
      aria-disabled={disabled}
      className={cn(
        'relative inline-flex h-6 w-12 shrink-0 items-center rounded-full transition-colors md:h-5 md:w-11',
        on ? 'bg-primary' : 'bg-muted-foreground/30',
      )}
    >
      <span
        className={cn(
          'inline-block h-5 w-7 rounded-full bg-card shadow transition-transform md:h-4 md:w-6',
          on ? 'translate-x-4.5' : 'translate-x-0.5',
        )}
      />
    </span>
  )
}
