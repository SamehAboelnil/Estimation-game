import { useNavigate } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rules from '../../../../docs/rules.md?raw'

/** Player-facing rules page rendered from docs/rules.md (D31). */
export function RulesScreen() {
  const navigate = useNavigate()
  return (
    <div className="w-full min-h-screen overflow-auto" style={{ background: '#111', color: '#e4e4e7' }}>
      <div className="max-w-2xl mx-auto p-4 pb-12">
        <button
          onClick={() => navigate(-1)}
          aria-label="Back"
          className="mb-4 text-sm"
          style={{ color: '#a1a1aa', cursor: 'pointer' }}
        >
          ← Back
        </button>
        <article data-testid="rules-content" className="rules-content">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{rules}</ReactMarkdown>
        </article>
      </div>
    </div>
  )
}
