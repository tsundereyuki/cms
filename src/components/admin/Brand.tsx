import React from 'react'

function Mark({ size }: { size: number }) {
  return (
    <svg aria-hidden="true" fill="none" height={size} viewBox="0 0 32 32" width={size}>
      <rect fill="currentColor" height="32" rx="8" width="32" />
      <path
        d="M10 9.5h8.5a4.5 4.5 0 0 1 0 9H13v4h-3v-13Zm3 3v3h5.5a1.5 1.5 0 0 0 0-3H13Z"
        fill="var(--theme-bg, #fff)"
      />
    </svg>
  )
}

/** Full logo, shown on the login screen. */
export function Logo() {
  return (
    <div className="cms-brand">
      <Mark size={44} />
      <div className="cms-brand__text">
        <span className="cms-brand__title">Personal CMS</span>
        <span className="cms-brand__subtitle">Editorial workspace</span>
      </div>
    </div>
  )
}

/** Compact mark, shown in the navigation. */
export function Icon() {
  return (
    <span className="cms-brand-icon">
      <Mark size={26} />
    </span>
  )
}
