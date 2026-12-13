import { useEffect, useState } from 'react';

export function useInView(threshold = 0.5, rootMargin = '0px') {
  const [element, setElement] = useState(null);
  const [visible, setVisible] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );

  useEffect(() => {
    if (!element || typeof IntersectionObserver === 'undefined')
      return undefined;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold, rootMargin },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, rootMargin, threshold]);

  return [setElement, visible];
}
