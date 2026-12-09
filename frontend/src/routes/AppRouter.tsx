import { useQuery } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { getHealthStatus } from '../api/health.api';
import { Layout } from '../components/Layout';

function FoundationHomePage() {
  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: getHealthStatus,
    retry: false,
  });

  return (
    <section>
      <h1>Eventora Platform Foundation</h1>
      <p>
        Frontend (React + Vite + TypeScript) and API client proxy are configured.
      </p>
      <p>
        Backend health:{' '}
        {healthQuery.isLoading
          ? 'Checking...'
          : healthQuery.isError
            ? 'Offline (start backend on port 3000 to verify /api/v1/health)'
            : healthQuery.data?.status ?? 'unknown'}
      </p>
    </section>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="*" element={<FoundationHomePage />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}
