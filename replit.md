# Digital Songbook Application

## Overview

This is a digital sheet music collection management application that allows users to organize, search, and view their personal songbook. The application provides an alphabetical index of songs, PDF/DOCX viewing capabilities, favorite marking, and file upload functionality. It's designed as a utility-focused productivity tool with a clean, document-centric interface inspired by Notion and Apple Books.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend Architecture

**Framework & Build System**
- React 18 with TypeScript for type-safe component development
- Vite as the build tool and development server with HMR (Hot Module Replacement)
- Wouter for lightweight client-side routing
- Single-page application (SPA) architecture

**UI Component System**
- Shadcn/ui component library using Radix UI primitives
- Tailwind CSS for utility-first styling with custom design tokens
- Design system based on Material Design principles with Inter font family
- Theme support (light/dark mode) managed via localStorage and CSS variables

**State Management**
- TanStack Query (React Query) for server state management, caching, and data synchronization
- Local React state (useState) for UI-specific state like search queries, selected songs, and dialog visibility
- No global state management library - keeping state local to components

**Layout Strategy**
- Two-column split interface: fixed-width sidebar (w-80) for navigation and flexible content area
- Responsive design with mobile breakpoints (768px)
- Alphabetical song index with sticky letter headers in sidebar
- Main content area for PDF viewer or document download interface

### Backend Architecture

**Server Framework**
- Express.js REST API with TypeScript
- Custom middleware for request logging and JSON parsing with raw body preservation
- HTTP server created via Node's built-in `http` module

**API Design**
- RESTful endpoints under `/api` prefix:
  - `GET /api/songs` - List all songs
  - `GET /api/songs/:id` - Get single song details
  - `POST /api/songs` - Create new song (with server-side validation)
  - `POST /api/songs/:id/favorite` - Toggle favorite status
  - Delete and update operations (inferred from storage interface)

**Validation & Type Safety**
- Zod schemas for runtime validation of incoming requests
- Drizzle-Zod integration for automatic schema generation from database models
- TypeScript types shared between client and server via `@shared` alias

### Data Storage Solutions

**Database**
- PostgreSQL as the primary database (configured via Drizzle)
- Neon Database serverless driver (`@neondatabase/serverless`)
- Schema managed via Drizzle ORM with migrations in `/migrations` directory

**Database Schema**
- `songs` table with fields:
  - `id` (UUID primary key, auto-generated)
  - `title` (text, required)
  - `fileName` (text, required)
  - `fileUrl` (text, required) - Changed from objectPath to fileUrl in actual implementation
  - `fileType` (text, required) - "pdf" or "docx"
  - `isFavorite` (boolean, defaults to false)
  - `scrollSpeed` (integer, default 50) - Auto-scroll speed in pixels per second
  - `lineSpacing` (integer, default 13) - Line height multiplied by 10 (1.3 = 13)
  - `transpose` (integer, default 0) - Audio transpose in semitones (-12 to +12)

**Storage Abstraction**
- `IStorage` interface defines data access contract
- `MemStorage` implementation for in-memory storage (development/testing)
- Architecture supports swapping storage implementations without affecting business logic

### File Storage

**Object Storage Integration**
- Google Cloud Storage via `@google-cloud/storage` SDK
- Replit Object Storage sidecar for credential management
- External account authentication using Replit's credential endpoint

**File Upload Flow**
1. Client requests signed upload URL from server
2. Server generates unique object path and returns upload URL
3. Client uploads file directly to object storage
4. Client sends song metadata (including objectPath) to create song record
5. Server validates object exists before creating database entry

**Supported File Types**
- PDF files for in-browser viewing via react-pdf (using PDF.js)
- DOCX files with in-browser text viewer using mammoth for raw text extraction
  - Auto-fit text sizing: Automatically calculates optimal font size (12-28px range) based on longest line length to fit width without wrapping
  - Manual text controls: +/- buttons for manual font size adjustment (12-28px range)
  - Responsive sizing: ResizeObserver + window resize/orientation listeners for live recalculation
  - No text wrapping: Uses `whitespace-pre` to preserve exact spacing for chord-to-lyric alignment
  - Chord chart support: Maintains proper alignment between chord lines and lyric lines by preventing any line wrapping
  - Compact vertical spacing: Line height of 1.3 to minimize vertical scrolling
  - Horizontal scroll: Overflow-x-auto if content exceeds viewport width (minimized by smart auto-fit)
  - Optimized for live performance: Perfect chord alignment, readable text, minimal scrolling
- Audio backing tracks (MP3/WAV/M4A/OGG) with custom audio player in both PDF and DOCX viewers
  - **Audio Transposition**: Pitch shifting using SoundTouch library for accurate semitone transposition
  - Range: -12 to +12 semitones (one octave up or down)
  - Per-song transpose settings saved to database
  - Tempo preserved during transposition (pitch changes without speed change)
  - Web Audio API integration for high-quality playback
  - Processing indicator shown during pitch shift calculations

### External Dependencies

**Third-Party Services**
- Google Cloud Storage for file/object storage
- Neon Database for serverless PostgreSQL hosting
- Replit infrastructure for development environment and deployment

**Key NPM Packages**
- `drizzle-orm` & `drizzle-kit` - Database ORM and migration tooling
- `@tanstack/react-query` - Server state management
- `react-pdf` - PDF rendering in browser
- `@radix-ui/*` - Headless UI component primitives
- `zod` - Schema validation
- `wouter` - Client-side routing
- `tailwindcss` - Utility-first CSS framework
- `express` - Web server framework
- `connect-pg-simple` - PostgreSQL session storage (for potential future auth)
- `soundtouch-ts` - Audio pitch shifting for backing track transposition
- `mammoth` - DOCX to text extraction for chord sheet rendering

**Development Tools**
- TypeScript for type safety across full stack
- Vite plugins for Replit-specific features (error overlay, cartographer, dev banner)
- ESBuild for server-side bundling in production builds

### Authentication & Authorization

**Current State**
- No authentication system currently implemented
- Session management dependencies present (`connect-pg-simple`) suggest future auth implementation planned
- Express middleware includes session handling setup in dependencies

**Security Considerations**
- Server-side validation of object paths to prevent unauthorized access
- File uploads validated for allowed MIME types (PDF, DOCX)
- Object storage uses private buckets with signed URLs for access control