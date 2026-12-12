import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, ApiError, parsePriceUsd, type StoreItem } from '../lib/api'
import { errorText } from '../config/errorText'
import { useAuthStore } from '../store/authStore'

const TYPE_LABEL: Record<string, string> = {
  card_deck:   'Card Deck',
  background:  'Background',
  avatar_item: 'Avatar',
  coins:       'Coins',
}

const TYPE_ICON: Record<string, string> = {
  card_deck:   '🃏',
  background:  '🌄',
  avatar_item: '🎨',
  coins:       '🪙',
}

function StoreCard({
  item,
  canAfford,
  owned,
  onBuy,
}: {
  item: StoreItem
  canAfford: boolean
  owned: boolean
  onBuy: (item: StoreItem) => void
}) {
  return (
    <div className="bg-gray-900 rounded-xl p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="text-2xl">{TYPE_ICON[item.type] ?? '🎁'}</span>
          <p className="text-white font-bold text-sm mt-1">{item.name}</p>
          <p className="text-gray-500 text-xs">{TYPE_LABEL[item.type] ?? item.type}</p>
        </div>
        <div className="text-right">
          {item.price_coins != null && (
            <p className="text-yellow-400 text-sm font-bold">{item.price_coins.toLocaleString()} 🪙</p>
          )}
          {parsePriceUsd(item.price_usd) !== null && (
            <p className="text-gray-400 text-xs">${(parsePriceUsd(item.price_usd) ?? 0).toFixed(2)}</p>
          )}
        </div>
      </div>

      <button
        onClick={() => onBuy(item)}
        disabled={owned || (!canAfford && item.price_coins != null)}
        className={`w-full py-2 rounded-lg text-sm font-bold transition-colors ${
          owned
            ? 'bg-gray-700 text-gray-500 cursor-default'
            : canAfford || item.price_usd != null
            ? 'bg-green-600 hover:bg-green-500 text-white'
            : 'bg-gray-700 text-gray-500 cursor-not-allowed'
        }`}
      >
        {owned ? 'Owned' : item.price_coins != null ? 'Buy with Coins' : 'Buy'}
      </button>
    </div>
  )
}

export default function Store() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const accessToken = useAuthStore((s) => s.accessToken)
  const refreshProfile = useAuthStore((s) => s.refreshProfile)

  const [items, setItems] = useState<StoreItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [buying, setBuying] = useState<string | null>(null)
  const [toast, setToast] = useState('')

  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    setLoading(true)
    setError('')
    api.store.items()
      .then(setItems)
      .catch(() => setError('Could not load the store. Check your connection and try again.'))
      .finally(() => setLoading(false))
  }, [attempt])

  async function handleBuy(item: StoreItem) {
    if (!accessToken || !user) {
      navigate('/')
      return
    }
    setBuying(item.id)
    try {
      await api.store.purchase({ item_id: item.id, receipt: '' }, accessToken)
      await refreshProfile()
      setToast(`Purchased "${item.name}"!`)
      setTimeout(() => setToast(''), 3000)
    } catch (e) {
      setToast(errorText(e instanceof ApiError ? e.code : null))
      setTimeout(() => setToast(''), 3000)
    } finally {
      setBuying(null)
    }
  }

  const coins = user?.coins ?? 0

  return (
    <div className="min-h-app bg-gray-950 flex flex-col items-center p-4 pt-8">
      {/* Header */}
      <div className="w-full max-w-md flex items-center justify-between mb-4">
        <button onClick={() => navigate(-1)} className="text-gray-400 text-sm hover:text-white">←</button>
        <h1 className="text-white font-bold text-xl">Store</h1>
        <span className="text-yellow-400 text-sm font-bold">{coins.toLocaleString()} 🪙</span>
      </div>

      {/* Toast */}
      {toast && (
        <div className="w-full max-w-md mb-4 bg-green-800 border border-green-600 rounded-xl px-4 py-2 text-white text-sm text-center">
          {toast}
        </div>
      )}

      {loading && <p className="text-gray-500 mt-8">Loading…</p>}
      {error && (
        <div role="alert" className="mt-4 flex flex-col items-center gap-3">
          <p className="text-red-400 text-sm text-center">{error}</p>
          <button onClick={() => setAttempt((n) => n + 1)} className="px-4 py-2 rounded-lg bg-gray-800 text-white text-sm">
            Try again
          </button>
        </div>
      )}

      {!loading && !error && items.length === 0 && (
        <p className="text-gray-500 mt-8 text-sm">No items available yet.</p>
      )}

      {!loading && !error && items.length > 0 && (
        <div className="w-full max-w-md grid grid-cols-2 gap-3">
          {items.map((item) => (
            <div key={item.id} className={buying === item.id ? 'opacity-60 pointer-events-none' : ''}>
              <StoreCard
                item={item}
                canAfford={item.price_coins == null || coins >= item.price_coins}
                owned={false}
                onBuy={handleBuy}
              />
            </div>
          ))}
        </div>
      )}

      {/* RevenueCat / AdMob disclaimer */}
      <p className="text-gray-600 text-xs text-center mt-6 max-w-xs">
        In-app purchases powered by RevenueCat. Real-money transactions coming soon.
      </p>
    </div>
  )
}
