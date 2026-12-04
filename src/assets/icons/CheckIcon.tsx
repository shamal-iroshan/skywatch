// A plain tick — marks a health check that is passing. Paints in currentColor.

export function CheckIcon({
  size = 12,
  ...props
}: React.ComponentProps<"svg"> & { size?: number }) {
  return (
    <svg width={size} height={size} viewBox='0 0 24 24' fill='none' aria-hidden='true' {...props}>
      <path
        d='M5 12.5l4.5 4.5L19 7.5'
        stroke='currentColor'
        strokeWidth={2.4}
        strokeLinecap='round'
        strokeLinejoin='round'
      />
    </svg>
  );
}
