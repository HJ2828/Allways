import { useEffect, useRef, useState } from 'react';

// 요소가 화면에 들어왔는지 (한 번 들어오면 계속 true)
// threshold: 요소가 얼마나 보이면 들어온 것으로 볼지 (0~1)
// rootMargin: 화면 가장자리를 얼마나 안쪽으로 볼지 (예: '0px 0px -160px 0px' = 아래 160은 화면 밖으로 봄)
// 돌려줌: [ref, inView] — ref를 요소에 붙입니다.
export function useInView(threshold = 0.5, rootMargin = '0px') {
  const ref = useRef(null);
  // 화면에 들어왔는지 알 수 없는 브라우저에서는 처음부터 보여 줍니다.
  const [inView, setInView] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined')
      return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold, rootMargin },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [threshold, rootMargin]);

  return [ref, inView];
}
