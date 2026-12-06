import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SiteProvider } from './context/SiteContext';
import { CartProvider } from './context/CartContext';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { CatalogPage } from './pages/CatalogPage';
import { ProductPage } from './pages/ProductPage';
import { QuotePage } from './pages/QuotePage';
import { AboutPage } from './pages/AboutPage';
import { ContactPage } from './pages/ContactPage';
import { NotFoundPage } from './pages/NotFoundPage';

export default function App() {
    return (
        <SiteProvider>
            <CartProvider>
                <BrowserRouter>
                    <Routes>
                        <Route element={<Layout />}>
                            <Route index element={<HomePage />} />
                            <Route path="produtos" element={<CatalogPage />} />
                            <Route path="produtos/:id" element={<ProductPage />} />
                            <Route path="orcamento" element={<QuotePage />} />
                            <Route path="empresa" element={<AboutPage />} />
                            <Route path="contato" element={<ContactPage />} />
                            {/* Endereços do site anterior */}
                            <Route path="carrinho" element={<Navigate to="/orcamento" replace />} />
                            <Route path="sobre" element={<Navigate to="/empresa" replace />} />
                            <Route path="*" element={<NotFoundPage />} />
                        </Route>
                    </Routes>
                </BrowserRouter>
            </CartProvider>
        </SiteProvider>
    );
}
