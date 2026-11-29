// One line wherever the app sends something to Google's Gemini AI to read, with a link to
// the privacy policy section that explains what Google may do with it.
export default function AiNote({ what = 'photo', style }) {
  return (
    <p className="ai-note tiny muted" style={style}>
      Google Gemini AI reads the {what}. <a href="/privacy/#ai" target="_blank" rel="noopener">How it's used</a>
    </p>
  );
}
