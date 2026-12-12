import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Loader2, Search } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { supabase } from '../lib/supabase';

export function LookupPage() {
  const navigate = useNavigate();
  const [orderCode, setOrderCode] = useState('');
  const [phoneLast4, setPhoneLast4] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!orderCode.trim() || phoneLast4.trim().length !== 4) {
      setError('Vui lòng nhập đúng Mã đơn hàng và 4 số cuối Số điện thoại.');
      return;
    }

    setLoading(true);
    const { data, error: rpcErr } = await supabase.rpc('lookup_ticket_safe', {
      p_order_code: orderCode.trim(),
      p_phone_last4: phoneLast4.trim(),
    });
    setLoading(false);

    if (rpcErr || !data?.ok || !data?.lookup_token) {
      setError(data?.message || 'Không tìm thấy vé khớp với thông tin đã nhập.');
      return;
    }

    navigate(`/ticket/${data.lookup_token}`);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <Navbar />
      <main className="flex-1 max-w-md w-full mx-auto px-4 py-10">
        <div className="bg-white rounded-2xl p-6 sm:p-8 shadow-sm border border-slate-200 space-y-5">
          <div className="text-center space-y-1">
            <div className="w-12 h-12 rounded-2xl bg-red-50 text-afc-red flex items-center justify-center mx-auto mb-2">
              <Search className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-black text-slate-900">Tra cứu vé điện tử</h1>
            <p className="text-xs sm:text-sm text-slate-500">
              Nhập mã đơn hàng và 4 số cuối số điện thoại để xem lại vé QR của bạn.
            </p>
          </div>

          <form onSubmit={handleLookup} className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Mã đơn hàng</label>
              <input
                type="text"
                required
                value={orderCode}
                onChange={(e) => setOrderCode(e.target.value.toUpperCase())}
                placeholder="VD: AFC261212-A1B2"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-afc-red focus:border-afc-red outline-none text-sm font-mono uppercase"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">4 số cuối số điện thoại</label>
              <input
                type="text"
                required
                maxLength={4}
                pattern="\d{4}"
                value={phoneLast4}
                onChange={(e) => setPhoneLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="VD: 5678"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-afc-red focus:border-afc-red outline-none text-sm font-mono"
              />
            </div>

            {error && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl afc-gradient text-white font-bold text-sm shadow hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Tìm vé của tôi</span>
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
