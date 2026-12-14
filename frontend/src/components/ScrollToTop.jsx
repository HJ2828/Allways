import Button from './Button.jsx';

export default function ScrollToTop({ enabled = true }) {
  if (!enabled) return null;
  return (
    <Button
      variant="primary"
      size="large"
      onClick={() =>
        window.scrollTo({
          top: 0,
          left: 0,
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)')
            .matches
            ? 'instant'
            : 'smooth',
        })
      }
    >
      맨 위로
    </Button>
  );
}
