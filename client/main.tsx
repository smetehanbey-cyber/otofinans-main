import "./global.css";

import { Toaster } from "@/components/ui/toaster";
import { createRoot } from "react-dom/client";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Index from "./pages/Index";
import Hakkimizda from "./pages/Hakkimizda";
import Finansmanlar from "./pages/Finansmanlar";
import Kampanyalar from "./pages/Kampanyalar";
import IsOrtakligi from "./pages/IsOrtakligi";
import BizeUlas from "./pages/BizeUlas";
import AdminProtected from "./pages/AdminProtected";
import NotFound from "./pages/NotFound";
import VisitTracker from "./components/VisitTracker";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <VisitTracker />
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/hakkimizda" element={<Hakkimizda />} />
          <Route path="/finansmanlar" element={<Finansmanlar />} />
          <Route path="/kampanyalar" element={<Kampanyalar />} />
          <Route path="/isortakligi" element={<IsOrtakligi />} />
          <Route path="/bizeulas" element={<BizeUlas />} />
          <Route path="/admin" element={<AdminProtected />} />
          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

const rootElement = document.getElementById("root");
if (rootElement && !rootElement.hasChildNodes()) {
  createRoot(rootElement).render(<App />);
}
