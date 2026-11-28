// App mark: an open ring with a round gap at the upper right and a dot sitting in
// that gap — a dish watching a satellite. The wordmark is not part of it; TopBar
// sets "Skywatch" in type beside it.
//
// Paints in currentColor so it inverts with the theme like the rest of the ink.

export function AppLogo({ size = 26, ...props }: React.ComponentProps<"svg"> & { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox='0 0 144 144'
      fill='none'
      role='img'
      aria-label='Skywatch'
      {...props}
    >
      <path
        d='M 75.66 30.16 A 42 42 0 1 0 113.84 68.34'
        stroke='currentColor'
        strokeWidth={12}
        strokeLinecap='round'
      />
      <circle cx='101.7' cy='42.3' r='10' fill='currentColor' />
    </svg>
  );
}
