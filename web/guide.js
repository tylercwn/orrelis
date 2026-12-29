/* The local models guide: shown in the Add a setup window, and saved as a plain text file from there. One text for both. */
const LocalGuide = (() => {
  const TITLE = 'Local models in Orrelis';
  const INTRO = 'A local model runs on your own Mac. It is free, needs no account or key, and your messages to it stay on this Mac. You can switch between local and paid models at any time, even in the middle of a chat.';
  const PARTS = [
    ['Set it up', [
      'Install **Ollama** (https://ollama.com) or **LM Studio** (https://lmstudio.ai). Both are free.',
      'Download a model in that app. Pick one that can **use tools**, because Claude Code needs them to read files and run commands.',
      'Set its memory, called **context length**, to at least **64K** (64000). In Ollama: Settings, then the context length slider. In LM Studio: the model’s load settings.',
      'Keep the app open. In LM Studio, also start its server: Developer, then Start server.',
      'In Orrelis: Settings, Setups, Add setup, then press **Add** beside the app.'], 1],
    ['Use it', [
      'Press the model button under the message box, pick Ollama or LM Studio, then a model.',
      'Switch back to a paid model in the same place. It works from the phone page too.']],
    ['Good to know', [
      '**Speed and quality:** most local models are slower and make more mistakes than Claude. It depends on the model and your Mac.',
      '**Memory:** Ollama starts at 4K on many Macs, which is too little for Claude Code. A bigger context length uses more of your Mac’s memory.',
      '**Privacy:** if you move a chat from a local model to a paid one, the paid model is sent the conversation so far.',
      '**Cloud models:** Ollama models with “cloud” in their name run on Ollama’s computers, not your Mac. The model list says so.']],
    ['If something goes wrong', [
      '**“Not running” or “not answering”:** open the app (in LM Studio, start its server too), then send your message again.',
      '**The model can’t use tools:** pick another model.',
      '**It forgets things or gives odd answers:** raise the context length to 64K or more.',
      '**LM Studio asks for a key:** switch off Require Authentication in its server settings.']],
    ['Official guides', [
      'Ollama with Claude Code: https://docs.ollama.com/integrations/claude-code',
      'Ollama context length: https://docs.ollama.com/context-length',
      'LM Studio with Claude Code: https://lmstudio.ai/docs/integrations/claude-code']],
  ];
  const rich = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/https:\/\/[^\s)]+/g, u => `<a href="${u}">${u.slice(8)}</a>`);
  const html = () => `<p>${rich(INTRO)}</p>` + PARTS.map(([head, items, steps]) => `<h3>${head}</h3><${steps ? 'ol' : 'ul'}>${items.map(i => `<li>${rich(i)}</li>`).join('')}</${steps ? 'ol' : 'ul'}>`).join('');
  const text = () => [TITLE, INTRO, ...PARTS.map(([head, items, steps]) => [head.toUpperCase(), ...items.map((i, n) => `${steps ? n + 1 + '.' : '-'} ${i}`)].join('\n'))].join('\n\n').replace(/\*\*/g, '') + '\n';
  return { TITLE, html, text };
})();
