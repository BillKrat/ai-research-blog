import type { EntityDataModel } from '@adventures/core';
import type { ConversationEntry } from '../../services/conversation.service';

export function preview(saved: EntityDataModel | undefined, title: string, body: string,
  replies: ConversationEntry[], excluded: ReadonlySet<string>) {
  const values = saved?.values ?? {};
  const display = saved?.display;
  const lines = (fields: string[]) => fields.map(key => {
    // Pointer values are internal IDs. Only share their readable labels.
    const value = display?.[key] ?? (['Author', 'Tags', 'ApprovedBy'].includes(key) ? null : values[key]);
    return value ? key + ': ' + value : '';
  }).filter(Boolean).join('\n');
  const groups = [
    ['Title', title], ['Content', body], ['Sources', values['Sources']], ['Findings', values['Findings']],
    ['Development', lines(['Branch', 'Repos'])],
    ['Details', lines(['Kind', 'Status', 'Approval', 'ApprovedBy', 'ApprovedAt', 'Author', 'DateCreated', 'Tags'])],
    ['Replies', replies.length ? 'recent' : ''],
  ].filter((pair): pair is [string, string] => !!pair[1]);
  const selected = groups.filter(([name]) => !excluded.has(name));
  // Reserve space for each section, then let longer sections use the remainder.
  let remaining = 16000 - selected.reduce((n, [name]) => n + name.length + 4, 0);
  const parts = new Map<string, string>();
  const warnings: string[] = [];
  for (const key of ['Author', 'Tags', 'ApprovedBy']) {
    if (!excluded.has('Details') && values[key] && !display?.[key]) warnings.push(key + ' omitted (no display name)');
  }
  const clip = (text: string, limit: number) => {
    if (text.length <= limit) return text;
    return text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '') + '…';
  };
  const size = ([name, text]: string[]) => name === 'Replies' ? replies.length * 902 : text.length;
  const ordered = [...selected].sort((a, b) => size(a) - size(b));
  ordered.forEach(([name, text], i) => {
    const limit = Math.floor(remaining / (ordered.length - i));
    let result = '';
    if (name === 'Replies') {
      let count = 0;
      for (let j = replies.length - 1; j >= 0; j--) {
        const line = replies[j].kind + ' — ' + replies[j].body;
        const piece = clip(line, Math.min(limit, 900));
        if (result && piece.length + result.length + 2 > limit) break;
        if (piece !== line && !warnings.includes('Replies shortened')) warnings.push('Replies shortened');
        result = piece + (result ? '\n\n' + result : '');
        count++;
      }
      if (count < replies.length) warnings.push('Showing latest ' + count + ' of ' + replies.length + ' replies');
    } else {
      result = clip(text, limit);
      if (result !== text) warnings.push(name + ' shortened');
    }
    remaining -= result.length;
    parts.set(name, name + ':\n' + result);
  });
  return { names: groups.map(([name]) => name), warnings, text: selected.map(([name]) => parts.get(name)).join('\n\n') };
}
