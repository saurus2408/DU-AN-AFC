import React, { createContext, useContext, useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { SystemSettings } from '../types/database';

const DEFAULT_SETTINGS: SystemSettings = {
  id: 1,
  site_name: 'AFC OFFLINE VIETNAM',
  site_subtitle: 'Hệ thống đăng ký vé Offline chính thức',
  logo_url: null,
  default_banner_url: null,
  primary_color: '#D71920',
  secondary_color: '#0F172A',
  contact_phone: '',
  contact_zalo: '',
  contact_facebook: '',
  contact_email: '',
  bank_name: '',
  bank_account_name: '',
  bank_account_number: '',
  bank_qr_url: null,
  auto_delete_proof_days: 7,
  data_retention_days: 1095,
  google_sheet_id: '',
  google_sheets_enabled: false,
  updated_at: '',
};

interface SettingsContextValue {
  settings: SystemSettings;
  loading: boolean;
  refreshSettings: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue>({
  settings: DEFAULT_SETTINGS,
  loading: true,
  refreshSettings: async () => {},
});

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);

  const applyThemeColors = (s: SystemSettings) => {
    document.documentElement.style.setProperty('--afc-primary', s.primary_color || '#D71920');
    document.documentElement.style.setProperty('--afc-secondary', s.secondary_color || '#0F172A');
  };

  const refreshSettings = async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    const { data } = await supabase.from('system_settings').select('*').eq('id', 1).maybeSingle();
    if (data) {
      const merged = { ...DEFAULT_SETTINGS, ...data };
      setSettings(merged);
      applyThemeColors(merged);
    }
    setLoading(false);
  };

  useEffect(() => {
    refreshSettings();
  }, []);

  return (
    <SettingsContext.Provider value={{ settings, loading, refreshSettings }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  return useContext(SettingsContext);
}
