import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** Safe markdown (no raw HTML) with checklists and tables. */
export const Markdown: React.FC<{ children: string; className?: string }> = ({ children, className = '' }) => (
  <div className={`md text-sm text-slate-200 leading-relaxed ${className}`}>
    <ReactMarkdown remarkPlugins={[remarkGfm]}
      components={{ a: ({ node, ...props }) => <a {...props} target="_blank" rel="noreferrer noopener" /> }}>
      {children}
    </ReactMarkdown>
  </div>
);
