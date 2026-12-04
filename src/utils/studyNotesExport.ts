import type { ChatMessage, VisualContentData, VoiceNote } from '../types';

function slugifyFilename(raw: string): string {
  const clean = (raw || 'modi-study-notes')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || 'modi-study-notes';
}

export function deriveSessionTitle(messages: ChatMessage[], fallback = 'New Conversation'): string {
  const firstUser = messages.find(
    (m) => m.role === 'user' && typeof m.text === 'string' && m.text.trim().length > 0
  );
  if (!firstUser) return fallback;
  const normalized = firstUser.text
    .replace(/\\\(|\\\)|\\\{|\\\}|\$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return fallback;
  return normalized.length > 52 ? `${normalized.slice(0, 50).trimEnd()}…` : normalized;
}

export function formatVisualContentMarkdown(vc?: VisualContentData): string {
  if (!vc) return '';
  const parts: string[] = [];

  if (vc.type === 'diagram') {
    const code = (vc.diagramCode || vc.code || '').trim();
    if (vc.title) parts.push(`### Diagram: ${vc.title}`);
    if (code) {
      parts.push('```mermaid\n' + code + '\n```');
    }
    if (vc.summary) parts.push(vc.summary);
  } else if (vc.type === 'code') {
    const lang = (vc.language || 'text').trim();
    if (vc.title) parts.push(`### Code: ${vc.title}`);
    if (vc.code) {
      parts.push('```' + lang + '\n' + vc.code.trim() + '\n```');
    }
    if (vc.executionOutput) {
      parts.push(`**Output:**\n\`\`\`text\n${vc.executionOutput.trim()}\n\`\`\``);
    }
    if (vc.summary) parts.push(vc.summary);
  } else if (vc.type === 'math') {
    if (vc.title) parts.push(`### ${vc.title}`);
    if (vc.mathProblem) parts.push(`**Problem:** ${vc.mathProblem}`);
    if (Array.isArray(vc.mathSteps) && vc.mathSteps.length > 0) {
      for (const step of vc.mathSteps) {
        parts.push(`**Step ${step.stepNumber}: ${step.title}**`);
        if (step.explanation) parts.push(step.explanation);
        if (step.formula) {
          const f = step.formula.trim();
          parts.push(f.startsWith('$') ? f : `$$\n${f}\n$$`);
        }
      }
    }
    if (vc.finalAnswer) parts.push(`**Final Answer:** \`${vc.finalAnswer}\``);
    if (vc.verification?.calculationStatus) {
      parts.push(`*Verification: ${vc.verification.calculationStatus}*`);
    }
    if (vc.summary) parts.push(vc.summary);
  } else if (vc.type === 'table' && vc.tableHeaders?.length) {
    if (vc.title) parts.push(`### ${vc.title}`);
    const headers = vc.tableHeaders.map((h) => String(h).replace(/\|/g, '\\|'));
    parts.push(`| ${headers.join(' | ')} |`);
    parts.push(`| ${headers.map(() => '---').join(' | ')} |`);
    for (const row of vc.tableRows || []) {
      const cells = headers.map((_, i) => String(row[i] ?? '').replace(/\|/g, '\\|'));
      parts.push(`| ${cells.join(' | ')} |`);
    }
  } else if ((vc.type === 'steps' || vc.type === 'list') && vc.items?.length) {
    if (vc.title) parts.push(`### ${vc.title}`);
    vc.items.forEach((item, idx) => {
      parts.push(vc.type === 'steps' ? `${idx + 1}. ${item}` : `- ${item}`);
    });
  } else if (vc.type === 'command' && vc.command) {
    if (vc.title) parts.push(`### ${vc.title}`);
    parts.push('```bash\n' + vc.command.trim() + '\n```');
  } else if (vc.type === 'link' && vc.url) {
    parts.push(`- [${vc.urlLabel || vc.title || vc.url}](${vc.url})`);
  } else if (vc.type === 'image') {
    const desc = vc.prompt || vc.title || 'Generated image';
    if (vc.imageUrl && !vc.imageUrl.startsWith('data:')) {
      parts.push(`![${desc}](${vc.imageUrl})`);
    } else {
      parts.push(`> *Generated Visual (${vc.title || 'Image'}):* ${desc}`);
    }
  } else if (vc.type === 'visualizer' && vc.visualizer) {
    const vis = vc.visualizer;
    parts.push(`### Interactive Visualizer: ${vis.title || vc.title || 'Simulation'}`);
    if (vis.subtitle) parts.push(`*${vis.subtitle}*`);
    const pseudoLines = Array.isArray(vis.pseudocode)
      ? vis.pseudocode
      : typeof vis.pseudocode === 'string'
        ? String(vis.pseudocode).split(/\r?\n/).filter(Boolean)
        : [];
    if (pseudoLines.length > 0) {
      parts.push('```text\n' + pseudoLines.join('\n') + '\n```');
    }
    if (Array.isArray(vis.frames) && vis.frames.length > 0) {
      parts.push('**Step-by-Step Execution Trace:**');
      vis.frames.slice(0, 25).forEach((frame, idx) => {
        const label = frame.title ? `${frame.title}: ` : '';
        const vars =
          frame.variables && Object.keys(frame.variables).length > 0
            ? ` (${Object.entries(frame.variables)
                .map(([k, v]) => `${k}=${v}`)
                .join(', ')})`
            : '';
        parts.push(`${idx + 1}. **${label}**${frame.explanation}${vars}`);
      });
    }
  }

  return parts.join('\n\n');
}

export function sessionToMarkdown(
  title: string,
  messages: ChatMessage[],
  updatedAt?: string
): string {
  const lines: string[] = [];
  const dateStr = updatedAt
    ? new Date(updatedAt).toLocaleString()
    : new Date().toLocaleString();

  lines.push(`# ${title || 'Modi Study Session'}`);
  lines.push('');
  lines.push(`*Exported from Modi AI Assistant on ${dateStr}*`);
  lines.push('');
  lines.push('---');
  lines.push('');

  for (const m of messages) {
    if (!m.text?.trim() && !m.visualContent) continue;
    const who = m.role === 'user' ? 'You' : 'Modi';
    const timeLabel = m.timestamp
      ? new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : '';
    lines.push(`## ${who}${timeLabel ? ` (${timeLabel})` : ''}`);
    lines.push('');
    if (m.text?.trim()) {
      lines.push(m.text.trim());
      lines.push('');
    }
    const visualMd = formatVisualContentMarkdown(m.visualContent);
    if (visualMd) {
      lines.push(visualMd);
      lines.push('');
    }
    if (m.citations && m.citations.length > 0) {
      lines.push('**Sources:**');
      for (const cite of m.citations) {
        if (cite.url) {
          lines.push(`- [${cite.title || cite.url}](${cite.url})`);
        }
      }
      lines.push('');
    }
    lines.push('---');
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

export function notesToMarkdown(notes: VoiceNote[], heading = 'Modi Saved Study Notes'): string {
  const lines: string[] = [];
  lines.push(`# ${heading}`);
  lines.push('');
  lines.push(`*Exported ${notes.length} note${notes.length === 1 ? '' : 's'} on ${new Date().toLocaleString()}*`);
  lines.push('');
  lines.push('---');
  lines.push('');

  for (const note of notes) {
    lines.push(`## ${note.title || 'Saved Study Note'}`);
    const dateStr = note.createdAt ? new Date(note.createdAt).toLocaleString() : '';
    const tagStr = note.tags?.length ? ` · Tags: ${note.tags.map((t) => `#${t}`).join(' ')}` : '';
    if (dateStr || tagStr) {
      lines.push(`*${dateStr}${tagStr}*`);
      lines.push('');
    }
    if (note.content?.trim()) {
      lines.push(note.content.trim());
      lines.push('');
    }
    const visualMd = formatVisualContentMarkdown(note.visualContent);
    if (visualMd) {
      lines.push(visualMd);
      lines.push('');
    }
    lines.push('---');
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

export function downloadMarkdownFile(title: string, markdownContent: string): void {
  const blob = new Blob([markdownContent], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slugifyFilename(title)}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
