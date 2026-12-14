# TrailDeck

**A smarter way to manage legal cases, documents, and client communication.**

TrailDeck is a legal case management platform built to help lawyers keep their cases, documents, hearings, and client interactions organized in one place.

It combines everyday case-management tools with AI-powered document summaries and case-specific search, making it easier to find relevant information without manually going through every document.

> **Note:** TrailDeck is an academic software project, not a legal advisory system. AI-generated information and extracted details should always be checked against the original documents.

## What can you do with TrailDeck?

- **Manage cases and clients** – Create cases, maintain client records, and keep case-related information organized.
- **Upload and manage documents** – Store case documents, extract text from supported PDFs and text files, and generate AI-powered summaries.
- **Ask questions about a case** – Ask questions in natural language and get answers grounded in that case's indexed documents, with source citations.
- **Find documents faster** – Search across your cases using keywords or semantic search.
- **Track hearings and tasks** – Manage hearing dates, task priorities, deadlines, and completion status.
- **Keep track of case activity** – View important events, document uploads, hearings, and extracted dates through a chronological timeline.
- **Work with clients** – Invite clients to a restricted portal where they can view their cases, access shared documents, and respond to document requests.
- **Request documents from clients** – Send document requests, review submitted files, and accept or reject them.
- **Generate case reports** – View and print organized reports containing case details, documents, hearings, and activity history.

## Built with

| Area | Technologies |
|---|---|
| Frontend | React 19, Vite, React Router, Tailwind CSS 4 |
| Backend | Node.js, Express 5 |
| Database | PostgreSQL, Neon, Prisma ORM, pgvector |
| AI integration | Google Gemini API |
| Authentication | JWT, bcryptjs, rotating refresh-token sessions |
| File storage | Neon S3-compatible object storage |
| Validation and security | Zod, Helmet, express-rate-limit |

## How the application works

TrailDeck has two main user roles:

**Lawyer**
- Manages clients and cases.
- Uploads and reviews documents.
- Uses AI summaries, case-based questions, and semantic search.
- Tracks hearings, tasks, and document requests.
- Generates printable case reports.

**Client**
- Accesses the application through an invitation.
- Views only their associated cases.
- Checks scheduled hearings.
- Downloads documents explicitly shared by their lawyer.
- Uploads documents in response to requests.

Client and lawyer access is separated through server-side authorization checks.

## A closer look at the AI features

TrailDeck uses Google Gemini for document summaries, question answering, and embeddings.

For case-based question answering, the application uses a Retrieval-Augmented Generation (RAG) approach:

1. Extract text from supported documents.
2. Split the text into smaller overlapping chunks.
3. Generate vector embeddings and store them in PostgreSQL using pgvector.
4. Retrieve relevant chunks when a question is asked.
5. Generate an answer using the retrieved case documents.
6. Return the answer with validated source citations.

The retrieval process is scoped to the selected case. When sufficient supporting evidence is unavailable, the application can return a not-found response instead of generating an unsupported answer.

## Getting started

### Prerequisites

- Node.js 22 or later
- PostgreSQL database (Neon recommended)
- Gemini API key (for AI features)
- Neon-compatible object storage (for document storage)

### 1. Clone the repository

```bash
git clone https://github.com/kmanaswini6/traildeck.git
cd traildeck
```

### 2. Set up the backend

```bash
cd server
npm install
```

Create your environment file:

```powershell
copy .env.example .env
```

Configure the required database credentials and application secrets in `server/.env`.

Run database migrations:

```bash
npx prisma migrate deploy
```

Start the backend:

```bash
npm run dev
```

The backend runs at `http://localhost:5000` by default.

### 3. Set up the frontend

Open another terminal:

```bash
cd client
npm install
```

Create the frontend environment file:

```powershell
copy .env.example .env
```

Set the backend URL:

```env
VITE_API_URL=http://localhost:5000
```

Start the frontend:

```bash
npm run dev
```

The application will be available at `http://localhost:5173`.

### 4. Demo data

A database seed command is available:

```bash
cd server
npx prisma db seed
```

Configure the required seed credentials in the backend environment before running it.

## Testing

The project includes unit, route, and integration tests.

Run backend tests:

```bash
cd server
npm test
```

Run integration tests against your development database:

```bash
npx vitest run --config vitest.integration.config.js
```

Check the frontend:

```bash
cd client
npm run lint
npm run build
```

## Project documentation

For more information about the implementation:

- [Architecture](docs/architecture.md)
- [API Reference](docs/api.md)
- [Security and Authorization](docs/security.md)
- [Project Structure](docs/project-structure.md)
- [Deployment Guide](docs/deployment.md)
- [RAG Evaluation](docs/eval/)
- [Viva Preparation](docs/viva.md)

## Current limitations

- Text extraction supports PDF and TXT files; OCR is not implemented.
- DOC, DOCX, and image files can be stored but are not text-extracted.
- Client document uploads remain disabled until a malware scanner is configured.
- Rate limiting currently uses an in-memory store.
- Password reset and multi-factor authentication are not implemented.
- Gemini free-tier terms may permit data use for product improvement. Do not upload confidential legal documents using an unsuitable API configuration.
- AI-generated summaries and answers require human verification.

See [docs/security.md](docs/security.md) before considering real-world use.

## Project status

TrailDeck is an academic full-stack engineering project developed as part of a B.Tech Computer Science and Engineering programme.

The project focuses on combining case management, secure document workflows, database design, AI-powered information retrieval, and role-based access control into one application.

**Developed by Manaswini Kolantla**  
B.Tech – Computer Science and Engineering
