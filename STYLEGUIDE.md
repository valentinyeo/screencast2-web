# Screencast2 Design Styleguide

This document defines the visual design system for Screencast2, based on Vercel's Geist Design System. **All UI components must follow these guidelines.**

## Design Philosophy

1. **Minimalist** - Remove visual noise. Every element must earn its place.
2. **High contrast** - Text must be readable. Use proper foreground/background pairings.
3. **Consistent spacing** - Use the spacing scale. No arbitrary pixel values.
4. **Subtle interactions** - Animations are fast (150-200ms) and purposeful.
5. **Accessibility first** - Focus states, reduced motion support, proper contrast ratios.

---

## Color System

### Dark Theme (Default)

| Token | Hex | Usage |
|-------|-----|-------|
| `bg` | `#000000` | Page background |
| `bgSecondary` | `#0a0a0a` | Card backgrounds, sidebars |
| `bgTertiary` | `#111111` | Elevated elements, hover states |
| `fg` | `#ffffff` | Primary text |
| `fgSecondary` | `#888888` | Secondary text, labels |
| `fgTertiary` | `#666666` | Muted text, placeholders |
| `border` | `#333333` | Default borders |
| `borderLight` | `#222222` | Subtle dividers |
| `accent` | `#0070f3` | Links, active states (Vercel blue) |
| `accentLight` | `#3291ff` | Hover accent |
| `error` | `#ff1a1a` | Error states |
| `success` | `#3291ff` | Success states |
| `warning` | `#f7b955` | Warning states |

### Light Theme

| Token | Hex | Usage |
|-------|-----|-------|
| `bg` | `#ffffff` | Page background |
| `bgSecondary` | `#fafafa` | Card backgrounds |
| `bgTertiary` | `#f5f5f5` | Elevated elements |
| `fg` | `#000000` | Primary text |
| `fgSecondary` | `#666666` | Secondary text |
| `fgTertiary` | `#888888` | Muted text |
| `border` | `#eaeaea` | Default borders |
| `borderLight` | `#f5f5f5` | Subtle dividers |
| `accent` | `#0070f3` | Links, active states |

### Usage Rules

- **Never hardcode colors** - Always use theme tokens
- **Text on dark bg** - Use `fg` (#fff) or `fgSecondary` (#888)
- **Borders** - Use `border` (#333) for visible, `borderLight` (#222) for subtle
- **Active/selected states** - Use `accent` (#0070f3) sparingly
- **No blue for decorative purposes** - Blue = interactive only

---

## Typography

### Font Stack

```css
font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
```

For code/monospace:
```css
font-family: 'Geist Mono', ui-monospace, 'SF Mono', Monaco, monospace;
```

### Font Sizes (in pixels)

| Name | Size | Weight | Usage |
|------|------|--------|-------|
| Page title | 24px | 600 | Main headings |
| Section title | 18px | 600 | Section headings |
| Card title | 14px | 600 | Card/group headings |
| Body | 14px | 400 | Default text |
| Body small | 13px | 400 | Secondary content |
| Caption | 12px | 400 | Meta info, timestamps |
| Micro | 11px | 500 | Badges |
| Stat value | 10px | 500 | Inline stats |
| Stat label | 7px | 400 | Stat labels (uppercase) |

### Typography Rules

- **No font sizes below 11px** - Accessibility requirement
- **Use weight 500-600 for emphasis** - Not bold (700+)
- **Line height** - 1.4-1.6 for body text
- **Letter spacing** - Only for uppercase labels (0.2-0.5px)

---

## Spacing Scale

Use multiples of 4px for consistency:

| Token | Value | Usage |
|-------|-------|-------|
| `xs` | 4px | Tight gaps, icon padding |
| `sm` | 8px | Button padding, small gaps |
| `md` | 12px | Default gaps |
| `lg` | 16px | Section padding, card padding |
| `xl` | 24px | Page padding, large gaps |
| `2xl` | 32px | Section margins |

### Common Patterns

```javascript
// Button padding
padding: '8px 16px'  // 8px vertical, 16px horizontal

// Card padding
padding: '16px'

// Page content padding
padding: '24px'

// Gap between items in a row
gap: 8  // or 12 for looser

// Section margins
marginBottom: 32
```

---

## Border Radius

| Usage | Value |
|-------|-------|
| Small elements (badges) | 4px |
| Buttons, inputs | 6px |
| Cards | 8px |
| Large containers | 12px |
| Pills/tags | Full height (e.g., 10px for small) |

---

## Component Patterns

### Primary Button (White on dark)

```javascript
{
  background: '#fff',
  color: '#000',
  border: 'none',
  borderRadius: 6,
  padding: '8px 16px',
  fontSize: 13,
  fontWeight: 500,
  cursor: 'pointer',
}
```

### Secondary Button (Ghost/outline)

```javascript
{
  background: 'transparent',
  color: theme.fgSecondary,      // #888
  border: `1px solid ${theme.border}`,  // #333
  borderRadius: 6,
  padding: '8px 16px',
  fontSize: 13,
  cursor: 'pointer',
}
```

### Danger Button

```javascript
{
  background: '#dc2626',
  color: '#fff',
  border: 'none',
  borderRadius: 6,
  padding: '8px 16px',
  fontSize: 13,
  cursor: 'pointer',
}
```

### Icon Button

```javascript
{
  background: 'transparent',
  border: `1px solid ${theme.border}`,
  color: theme.fgSecondary,
  padding: '8px 12px',
  borderRadius: 6,
  cursor: 'pointer',
  fontSize: 14,
}
```

### Card

```javascript
{
  background: theme.bgSecondary,  // #0a0a0a
  border: `1px solid ${theme.borderLight}`,  // #222
  borderRadius: 8,
  padding: '16px',
}
```

### Input Field

```javascript
{
  background: theme.bgTertiary,  // #111
  border: `1px solid ${theme.border}`,  // #333
  borderRadius: 6,
  color: theme.fg,
  padding: '8px 12px',
  fontSize: 13,
}
```

### Tab Button (Inactive)

```javascript
{
  background: 'transparent',
  border: 'none',
  borderBottom: '2px solid transparent',
  color: theme.fgTertiary,  // #666
  padding: '12px 16px',
  fontSize: 14,
  fontWeight: 400,
  opacity: 0.6,
}
```

### Tab Button (Active)

```javascript
{
  color: theme.fg,  // #fff
  borderBottomColor: theme.accent,  // #0070f3
  fontWeight: 500,
  opacity: 1,
}
```

**Note**: Active tabs use a white underline OR accent blue underline, never a blue background.

---

## Transitions

Standard transition for interactive elements:

```javascript
transition: 'color 0.2s, border-color 0.2s, background-color 0.2s'
```

### Reduced Motion

Always include reduced motion support:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
```

---

## Accessibility

### Focus States

All interactive elements must have visible focus indicators:

```javascript
// On focus-visible (keyboard only)
outline: `2px solid ${theme.accent}`,
outlineOffset: 2,
```

### ARIA Labels

All icon-only buttons must have `aria-label`:

```jsx
<button aria-label="Delete video" title="Delete (D)">
  🗑️
</button>
```

### Keyboard Shortcuts

When showing shortcut hints:
- Use `title` attribute for tooltips
- Format: `"Action Name (Shortcut)"`
- Example: `title="Copy to clipboard (Ctrl+C)"`

---

## Grid & List Layouts

### Video/Screenshot Grid

```javascript
{
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
  gap: 16,
}
```

### Video Card Aspect Ratio

```javascript
// Thumbnail container
{
  aspectRatio: '16/9',
  borderRadius: 6,
  overflow: 'hidden',
}
```

---

## Common Mistakes to Avoid

1. **Using blue backgrounds for active states** - Use white underline or border instead
2. **Hardcoded color values** - Always use theme tokens
3. **Inconsistent padding** - Stick to the spacing scale
4. **Missing hover/focus states** - Every interactive element needs feedback
5. **Font sizes below 11px** - Use 11px minimum for readability
6. **Heavy font weights** - 600 max, avoid 700+
7. **Excessive animations** - Keep durations under 200ms

---

## Quick Reference

### Minimal Dark Mode Palette

```
Background:    #000000 (pure black)
Surface:       #0a0a0a (near black)
Elevated:      #111111 (dark gray)
Border:        #333333 (medium gray)
Text Primary:  #ffffff (white)
Text Secondary:#888888 (gray)
Text Muted:    #666666 (dark gray)
Accent:        #0070f3 (Vercel blue)
```

### Button Styles Summary

| Type | Background | Text | Border |
|------|------------|------|--------|
| Primary | #fff | #000 | none |
| Secondary | transparent | #888 | #333 |
| Danger | #dc2626 | #fff | none |
| Ghost | transparent | #888 | #333 |

### Spacing Cheatsheet

```
4px  - icon gaps
8px  - button padding, list gaps
12px - card content gaps
16px - card padding, page margins
24px - section padding
32px - section margins
```

---

## Implementation Notes

The theme system is defined in `src/App.tsx`:

```javascript
// Theme tokens
const themes: Record<'light' | 'dark', ThemeTokens> = { ... }

// Styles are created via
const styles = createThemedStyles(theme)
```

When adding new components:
1. Add style definitions to `createThemedStyles()`
2. Use theme tokens, not hardcoded colors
3. Follow the spacing scale
4. Include hover/focus states
5. Add keyboard shortcut hints where applicable
