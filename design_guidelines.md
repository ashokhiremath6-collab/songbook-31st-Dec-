# Digital Songbook Application - Design Guidelines

## Design Approach
**Selected Approach:** Design System (Material Design) with inspiration from Notion's clean document management and Apple Books' reading interface

**Justification:** This is a utility-focused productivity tool where efficiency, clarity, and document readability are paramount. The "book-like" experience requires familiar, scannable patterns.

## Core Design Elements

### A. Typography
- **Primary Font:** Inter or SF Pro Display (clean, modern sans-serif via Google Fonts)
- **Hierarchy:**
  - App Title/Header: text-2xl font-bold
  - Song Titles in Index: text-base font-medium
  - Section Headers: text-lg font-semibold
  - Body/Metadata: text-sm font-normal
  - Button Text: text-sm font-medium

### B. Layout System
**Spacing Primitives:** Tailwind units of 2, 4, 6, and 8 (p-2, m-4, gap-6, py-8)
- Consistent padding: p-6 for cards, p-8 for main sections
- List item spacing: gap-2 for tight lists, gap-4 for breathing room
- Section margins: my-8 between major sections

**Container Strategy:**
- Max-width container: max-w-6xl mx-auto for main content
- Sidebar: Fixed w-80 for index navigation
- Document viewer: Flexible width to fill remaining space

## C. Component Library

### Layout Structure (Two-Column Split)
- **Left Sidebar (w-80, fixed):** Alphabetical index, search, favorites filter
- **Right Content Area (flex-1):** Document viewer, upload interface, song details

### Navigation Components
1. **Alphabetical Index List**
   - Sticky alphabet headers (A, B, C...) with text-xs tracking-wider uppercase
   - Song items as clickable rows with hover states
   - Each row: Song title + metadata (format indicator: PDF/DOC icon)
   - Favorite star icon inline with song title

2. **Top Navigation Bar**
   - App branding/logo (left)
   - Search bar (center, max-w-md)
   - "Add Song" button (right, primary action)
   - Total song count indicator

### Core Components
3. **Song List Item**
   - Horizontal layout with song title, file format badge, favorite toggle
   - Subtle dividers between items
   - Truncate long titles with ellipsis
   - Active state when song is currently open

4. **Upload Modal/Drawer**
   - Large drag-and-drop zone with prominent border
   - Multiple upload methods: file browser, URL input, cloud import buttons
   - Progress indicators for uploads
   - Form fields: Song title (required), tags/notes (optional)

5. **Document Viewer**
   - Embedded PDF viewer using browser native or PDF.js
   - Zoom controls (+/-) and full-screen toggle
   - Page navigation for multi-page sheets
   - "View Original" link to download/open in new tab

6. **Filter/Search Panel**
   - Search input with icon (magnifying glass)
   - Toggle buttons: "All Songs" | "Favorites"
   - Optional tags/categories filter chips

7. **Empty States**
   - "No songs yet" with prominent "Add Your First Song" button
   - "No search results" with clear messaging

### Buttons & Actions
- **Primary Action:** Filled button with rounded-lg for "Add Song"
- **Secondary Actions:** Outlined or ghost buttons for "Cancel", "Remove"
- **Icon Buttons:** For favorites (star), delete (trash), download
- **Button Sizes:** Standard (px-4 py-2), Small (px-3 py-1.5) for inline actions

## D. Interaction Patterns
- Click song title → Load sheet in viewer, highlight in index
- Drag-and-drop directly into index area for quick uploads
- Keyboard navigation: Arrow keys to navigate song list, Enter to open
- Smooth scroll to active song in long alphabetical lists
- Instant search filtering (no submit button needed)

## E. Responsive Behavior
- **Desktop (lg+):** Two-column split as described
- **Tablet (md):** Collapsible sidebar, hamburger menu toggle
- **Mobile:** Full-width index view, tap to open viewer in full-screen overlay

## F. Animations
**Minimal, purposeful only:**
- Smooth scrolling to active song
- Fade-in for document viewer content load
- Subtle slide-in for upload modal

## Images
No hero images needed. This is a functional tool where the user's uploaded sheet music is the primary visual content.

**Icon Usage:** Font Awesome via CDN for file-type icons (fa-file-pdf, fa-file-word), star (fa-star), search (fa-search), upload (fa-upload)