# Web Interface Guidelines Review - Screencast2

**Date:** 2026-01-24
**Reviewed Files:** src/App.tsx, index.html
**Focus:** Desktop app interface (main view and settings)

---

## 🔴 Critical Issues

### Accessibility

**src/App.tsx:1704** - `autoFocus` used on filename input
- Minimize `autoFocus` usage per guidelines
- Consider if this is truly necessary for UX

**src/App.tsx:2306-2308** - Icon-only settings button missing `aria-label`
```tsx
<button style={styles.settingsButtonSmall} onClick={() => setView('settings')}>
  ⚙️
</button>
```
- Icon-only buttons require `aria-label`
- Should be: `<button aria-label="Settings" ...>`

**src/App.tsx:1899-1904** - Multiple icon-only action buttons missing `aria-label`
```tsx
<button style={styles.actionIconButton} onClick={(e) => { ... }} title="Open File">
  ▶
</button>
```
- While `title` provides tooltip, `aria-label` is required for screen readers
- All icon buttons (▶, 📋, 🔗, ☁, ×) need `aria-label`

**src/App.tsx:2130-2138** - Password input missing `autocomplete="off"` or `autocomplete="new-password"`
```tsx
<input type="password" style={styles.settingInput} value={apiKey} ... />
```
- API keys should have `autocomplete="off"` to prevent browser suggestions
- Applies to all three API key inputs (lines 2130, 2146, 2166)

**index.html:5** - Missing `lang` attribute enhancement
```html
<html lang="en">
```
- While present, consider if the app should detect user locale

### Forms

**src/App.tsx:2018-2031** - Select dropdown missing explicit label
```tsx
<select style={styles.settingSelect} value={codec} onChange={...}>
```
- Form controls need `<label>` with `htmlFor` or wrapping label
- Same issue for bitrate select (line 2038), both API key inputs, and upload secret input

**src/App.tsx:2133** - Input placeholder should not be sole label
```tsx
placeholder="gsk_..."
```
- Placeholder disappears on focus; need persistent label

### Focus States

**src/App.tsx:2412-3139** - All interactive elements missing `focus-visible` styles
- No focus indicators defined in styles object
- All buttons, inputs, selects need `focus-visible:ring-*` equivalent
- Currently styles are inline objects, need to add focus state handling

---

## 🟡 Important Issues

### Typography

**src/App.tsx:1221-1224** - Hardcoded date/time format
```tsx
const formatDate = (iso: string) => {
  const d = new Date(iso)
  return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}
```
- Should use `Intl.DateTimeFormat` for internationalization
- Current implementation doesn't respect user locale preferences

**src/App.tsx:499** - Using browser's `toLocaleTimeString` without options
```tsx
const timestamp = new Date().toLocaleTimeString()
```
- Should specify format explicitly with `Intl.DateTimeFormat`

**src/App.tsx:2846** - No typographic refinement
- Missing `text-wrap: balance` on headings
- No `font-variant-numeric: tabular-nums` on number columns (file sizes, durations)

### Content Handling

**src/App.tsx:2533-2536** - Text truncation without `min-width: 0` on flex parent
```tsx
videoNameMain: {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
}
```
- Parent `videoInfoMain` (line 2526) has `minWidth: 0` ✓, but should verify all truncation contexts

**src/App.tsx:3082-3084** - File path truncation without break-words fallback
```tsx
settingPath: {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap'
}
```
- Very long paths might need `word-break: break-all` as fallback

### Animation

**src/App.tsx:2513** - Transition without `prefers-reduced-motion` check
```tsx
transition: 'background 0.1s',
```
- All animations should honor `prefers-reduced-motion`
- Also affects lines 2569, 2862

**src/App.tsx:2569** - Multiple transitions without motion preference check
```tsx
transition: 'background 0.1s, color 0.1s',
```

### Navigation & State

**src/App.tsx:1738-1745** - External link missing security attributes
```tsx
<a href={selectedVideo.cloudflareUrl} target="_blank" rel="noopener noreferrer">
```
- Has `noopener noreferrer` ✓, but consider adding explicit security notice for external links

**src/App.tsx:1802** - Destructive action with confirmation ✓
```tsx
if (confirm('Delete this video? This will remove the file from disk.'))
```
- Good: Uses confirmation before deletion

### Touch & Interaction

**index.html:8-12** - No `touch-action: manipulation` on buttons
- Should add to prevent double-tap zoom delay on touch devices
- Apply globally or per-button in styles

---

## 🟢 Good Practices Found

### Accessibility

**src/App.tsx:1899-1904** - Using `title` attribute for tooltips ✓
- While `aria-label` is still needed, `title` provides visual tooltip

**src/App.tsx:1678-1680** - Back button with clear label ✓
```tsx
<button style={styles.backButton} onClick={...}>← Back</button>
```

### Forms

**src/App.tsx:1694-1702** - Proper keyboard handling for inline editing ✓
```tsx
onKeyDown={(e) => {
  if (e.key === 'Enter') { ... }
  else if (e.key === 'Escape') { ... }
}}
```

**src/App.tsx:2133** - Correct input type for password ✓
```tsx
<input type="password" ...
```

**src/App.tsx:1780** - Disabled state properly reflected ✓
```tsx
disabled={selectedVideo.transcribing}
```

### Navigation & State

**src/App.tsx:938-944** - Share URL automatically copied to clipboard ✓
```tsx
navigator.clipboard.writeText(shareUrl).then(() => {
  addLog(`Share URL copied to clipboard: ${shareUrl}`)
})
```

### Content Handling

**src/App.tsx:1842-1846** - Empty states handled explicitly ✓
```tsx
{!selectedVideo.transcript && !selectedVideo.transcribing && (
  <div style={styles.emptyState}>...</div>
)}
```

---

## 📋 Recommendations Summary

### Priority 1 (Fix Now)
1. Add `aria-label` to all icon-only buttons
2. Add proper `<label>` elements to all form inputs
3. Add `autocomplete` attributes to password/API key inputs
4. Implement focus-visible states for all interactive elements
5. Replace hardcoded date/time formatting with `Intl` APIs

### Priority 2 (Fix Soon)
1. Add `prefers-reduced-motion` media query for all animations
2. Add `touch-action: manipulation` to buttons for mobile
3. Add typographic refinements (text-wrap, tabular-nums)
4. Consider internationalization strategy for the app

### Priority 3 (Consider)
1. Add skip link for keyboard navigation to main content
2. Consider dark mode `color-scheme` meta tag (already dark only)
3. Add loading states with `aria-live="polite"` for async operations
4. Consider virtualizing video list if >50 items expected

---

## Code Examples - How to Fix

### Fix: Icon-only buttons
```tsx
// Before
<button style={styles.actionIconButton} onClick={...} title="Open File">▶</button>

// After
<button
  style={styles.actionIconButton}
  onClick={...}
  title="Open File"
  aria-label="Open File"
>
  ▶
</button>
```

### Fix: Form labels
```tsx
// Before
<input type="password" style={styles.settingInput} value={apiKey} ... />

// After
<label htmlFor="groq-api-key" style={styles.settingTitle}>
  Groq Whisper API Key
</label>
<input
  id="groq-api-key"
  type="password"
  style={styles.settingInput}
  value={apiKey}
  autoComplete="off"
  ...
/>
```

### Fix: Focus states
```tsx
// Add to settingInput style
settingInput: {
  background: '#1a1a1a',
  border: '1px solid #333',
  borderRadius: 6,
  color: '#fff',
  padding: '8px 12px',
  fontSize: 13,
  minWidth: 200,
  // Add focus state (would need CSS-in-JS library or separate stylesheet)
  ':focus-visible': {
    outline: '2px solid #fff',
    outlineOffset: '2px'
  }
}

// OR use inline style with onFocus/onBlur handlers
```

### Fix: Date formatting
```tsx
// Before
const formatDate = (iso: string) => {
  const d = new Date(iso)
  return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

// After
const formatDate = (iso: string) => {
  const d = new Date(iso)
  const dateFormatter = new Intl.DateTimeFormat(navigator.language, {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric'
  })
  const timeFormatter = new Intl.DateTimeFormat(navigator.language, {
    hour: '2-digit',
    minute: '2-digit'
  })
  return `${dateFormatter.format(d)} ${timeFormatter.format(d)}`
}
```

### Fix: Animations with motion preference
```tsx
// Add media query support
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

videoCardMain: {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: '10px 12px',
  background: 'transparent',
  borderRadius: 6,
  cursor: 'pointer',
  transition: prefersReducedMotion ? 'none' : 'background 0.1s',
}
```

---

## Summary Statistics

- **Total Critical Issues:** 8
- **Total Important Issues:** 12
- **Total Good Practices:** 8
- **Files Reviewed:** 2
- **Lines of Code Reviewed:** ~3,140

**Overall Assessment:** The app has a solid foundation with good empty state handling and keyboard support, but needs accessibility improvements (aria-labels, form labels, focus states) and internationalization work (date/time formatting).
