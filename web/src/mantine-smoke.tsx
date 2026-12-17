import '@mantine/core/styles.css';
import { Button, MantineProvider } from '@mantine/core';
import { createRoot } from 'react-dom/client';
import { useState } from 'react';

function Smoke() {
  const [count, setCount] = useState(0);
  return <MantineProvider><Button onClick={() => setCount(count + 1)}>Compatibility check: {count}</Button></MantineProvider>;
}

const root = document.getElementById('mantine-smoke');
if (root) createRoot(root).render(<Smoke />);
