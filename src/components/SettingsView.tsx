import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Check } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampAmount, clampText } from '../lib/format';
import type { StudioProfile } from '../types';

interface SettingsViewProps {
  uid: string;
  profile: StudioProfile | null;
}

export function SettingsView({ uid, profile }: SettingsViewProps) {
  const [studioName, setStudioName] = useState(
    profile?.studioName &&
      profile.studioName !== 'FotoEscolar' &&
      profile.studioName !== 'LUMINA'
      ? profile.studioName
      : 'MOMENTAI'
  );
  const [defaultIndividualPrice, setDefaultIndividualPrice] = useState(
    String(profile?.defaultIndividualPrice ?? 45)
  );
  const [defaultKitPrice, setDefaultKitPrice] = useState(
    String(profile?.defaultKitPrice ?? 120)
  );
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (profile) {
      setStudioName(
        profile.studioName &&
          profile.studioName !== 'FotoEscolar' &&
          profile.studioName !== 'LUMINA'
          ? profile.studioName
          : 'MOMENTAI'
      );
      setDefaultIndividualPrice(String(profile.defaultIndividualPrice));
      setDefaultKitPrice(String(profile.defaultKitPrice));
    }
  }, [profile]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const safeName = clampText(studioName, 120) || 'MOMENTAI';
    const ind = clampAmount(parseFloat(defaultIndividualPrice) || 0);
    const kit = clampAmount(parseFloat(defaultKitPrice) || 0);
    setSaving(true);
    setSavedNotice(false);

    try {
      const ref = doc(db, 'users', uid);
      if (profile) {
        await updateDoc(ref, {
          studioName: safeName,
          defaultIndividualPrice: ind,
          defaultKitPrice: kit,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ownerId: uid,
          studioName: safeName,
          defaultIndividualPrice: ind,
          defaultKitPrice: kit,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (error) {
      handleFirestoreError(
        error,
        profile ? OperationType.UPDATE : OperationType.CREATE,
        `users/${uid}`
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-2xl">
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Configurações do Estúdio
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            O nome do estúdio aparece no cabeçalho dos relatórios em PDF e planilhas Excel.
            Os valores padrão preenchem automaticamente ao cadastrar novas escolas.
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Nome do Estúdio / Fotógrafo
          </label>
          <input
            type="text"
            required
            maxLength={120}
            value={studioName}
            onChange={(e) => setStudioName(e.target.value)}
            placeholder="Ex.: Estúdio Luz & Escola"
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Preço Padrão — Foto Individual (R$)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              max="100000"
              value={defaultIndividualPrice}
              onChange={(e) => setDefaultIndividualPrice(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Preço Padrão — Kit de Fotos (R$)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              max="100000"
              value={defaultKitPrice}
              onChange={(e) => setDefaultKitPrice(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
            />
          </div>
        </div>

        <div className="pt-2 flex items-center justify-between gap-4">
          <div className="text-xs text-emerald-700 flex items-center gap-1.5 min-h-[20px]">
            {savedNotice && (
              <>
                <Check className="w-4 h-4" />
                <span>Configurações salvas com sucesso.</span>
              </>
            )}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            {saving ? 'Salvando...' : 'Salvar Configurações'}
          </button>
        </div>
      </form>
    </div>
  );
}
