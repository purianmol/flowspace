// Initials avatar with an optional "online" presence dot, shared by the navbar,
// the board header, and the members panel.
export default function Avatar({ name = '', size = 'md', online = false }) {
  const initials = name
    .split(' ')
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const sizes = {
    sm: 'h-6 w-6 text-[10px]',
    md: 'h-8 w-8 text-xs',
    lg: 'h-9 w-9 text-sm',
  };

  return (
    <span className={`relative inline-grid shrink-0 ${sizes[size] || sizes.md}`}>
      <span className="grid h-full w-full place-items-center rounded-full bg-ink text-xs font-semibold text-paper">
        {initials || '?'}
      </span>
      {online && (
        <span
          title="Online now"
          className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-paper bg-teal"
        />
      )}
    </span>
  );
}
