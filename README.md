# Haro AI

**An AI-powered personal assistant for learning, creating, problem-solving, and productivity.**

Haro AI is an interactive AI assistant that brings voice conversations, intelligent learning tools, coding support, visual simulations, exam preparation, document understanding, and real-time information into one unified platform.

Instead of switching between multiple tools, users can access a wide range of AI-powered capabilities through a single interactive experience.

## ✨ Features

### 1. Interactive Talking Avatar & Live Voice Studio
- Real-time voice conversations with an interactive talking avatar.
- Lip-sync animations for a more engaging experience.
- Multilingual voice interaction.
- Live conversational assistance.

### 2. Universal Exam & Interview Test Studio
- Create and take AI-powered tests.
- Full-screen examination interface.
- AI-based answer evaluation and feedback.
- Retry support with persistent learning context.

### 3. Algorithm, Data Structure & Physics Visualizers
- Interactive algorithm demonstrations.
- Visual explanations of data structures.
- Physics simulations with customizable inputs.
- Step-by-step code tracing and learning.

### 4. Diagram Studio & Automata Simulator
- Generate technical diagrams using Mermaid.
- Interactive DFA and NFA simulations.
- PDA and Turing Machine execution.
- Visualize state transitions and computational processes.

### 5. Math & MCQ Reasoning Cards
- Structured mathematical explanations.
- KaTeX-powered equation rendering.
- Symbolic and numerical verification.
- Interactive multiple-choice reasoning.

### 6. Code Sandbox & Web Component Preview
- Python and JavaScript code execution.
- HTML and React component previews.
- Isolated code execution environments.
- Live development and testing experience.

### 7. AI Image Generation & Editing
- Generate images using text prompts.
- Conversational image editing.
- Retrieve relevant real-world photographs.
- Support for creative visual tasks.

### 8. Multimodal Vision & Document Reading
- Camera and screen-sharing capabilities.
- Image and screenshot understanding.
- PDF and Office document reading.
- Support for code files and other documents.

### 9. Real-Time Widgets & Web Grounding
- Access real-time information through supported widgets.
- Weather, cricket scores, market information, and news.
- Web-grounded responses.
- Smart clarification when additional information is required.

### 10. Adaptive Learning & Personal Memory
- Personalized quizzes and flashcards.
- Study notes and session history.
- Persistent learning context.
- Markdown and PDF exports.

## 🛠️ Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| Styling | Tailwind CSS |
| Backend | Node.js, Express |
| AI Integration | Google Gemini API |
| Real-Time Communication | WebSockets |
| 3D & Animation | Three.js, Motion |
| Diagrams | Mermaid |
| Mathematical Rendering | KaTeX |
| PDF Generation | PDFKit |
| Icons | Lucide React |

## 🚀 Getting Started

Follow these steps to run Haro AI locally.

### Prerequisites

Make sure you have the following installed:

- [Node.js](https://nodejs.org/)
- npm (included with Node.js)
- A Google Gemini API key

### Installation

**1. Clone the repository**

```bash
git clone https://github.com/abhi23kk-hash/Haro-AI.git
```

**2. Navigate to the project directory**

```bash
cd Haro-AI
```

**3. Install dependencies**

```bash
npm install
```

**4. Create your environment file**

```bash
Copy-Item .env.example .env
```

**5. Configure your API key**

Open the `.env` file and add your Gemini API key:

```env
GEMINI_API_KEY=your_gemini_api_key
```

Replace the placeholder with your actual API key.

**6. Start the development server**

```bash
npm run dev
```

**7. Open the application**

Open the local URL displayed in your terminal.

## 📜 Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Build the application |
| `npm run preview` | Preview the production build |
| `npm run lint` | Run project checks |
| `npm run clean` | Clean generated build files |

## 📁 Project Structure

```text
Haro-AI/
│
├── public/                  # Static assets
│
├── server/                  # Backend modules
│
├── src/
│   ├── components/          # Reusable UI components
│   ├── data/                # Application data
│   ├── hooks/               # Custom React hooks
│   └── ...                  # Other application modules
│
├── server.ts                # Backend entry point
├── package.json             # Dependencies and scripts
├── .env.example             # Environment configuration template
└── README.md                # Project documentation
```

## ⚙️ Configuration

Haro AI uses environment variables to manage application configuration.

- Create a local `.env` file using `.env.example`.
- Add the required API credentials.
- Keep sensitive configuration out of source control.
- Restart the development server after changing environment variables.

## 🔐 Security

- Never commit API keys or passwords to the repository.
- Keep sensitive environment variables in your local `.env` file.
- Use `.env.example` only for documenting required variable names.
- Review external integrations and permissions before use.

## 🤝 Contributing

Contributions and suggestions are welcome.

1. Fork the repository.
2. Create a new branch for your changes.
3. Implement and test your improvements.
4. Commit your changes with a meaningful message.
5. Submit a pull request.

## 🙌 Acknowledgements

Haro AI is built using modern web technologies, AI services, and open-source libraries to create an interactive assistant experience.

---

<p align="center">

**Haro AI**

*One assistant. Multiple ways to learn, create, and get things done.*

</p>
