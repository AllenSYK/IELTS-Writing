'use client'

import { useCallback, useEffect, useState } from 'react'
import { MaterialIcon } from '@/components/app-ui'
import { useUserProfile } from '@/stores/user-profile-store'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import { LogoutButton } from '@/app/dashboard/LogoutButton'

const AVERAGE_SCORE_OPTIONS = Array.from({ length: 19 }, (_, index) => index / 2)

export function AccountSettings() {
  const { userId, accountLabel } = useUserSession()
  const {
    email,
    manualAverageScore,
    ensureServerProfile,
    updateManualAverageScore
  } = useUserProfile()
  const [editingAverage, setEditingAverage] = useState(false)
  const [averageInput, setAverageInput] = useState('auto')
  const [averageSaving, setAverageSaving] = useState(false)
  const [averageError, setAverageError] = useState<string | null>(null)
  const emailDisplay = email || accountLabel || '—'

  useEffect(() => {
    if (userId) void ensureServerProfile()
  }, [ensureServerProfile, userId])

  const startAverageEditing = useCallback(() => {
    setAverageInput(manualAverageScore === null ? 'auto' : String(manualAverageScore))
    setAverageError(null)
    setEditingAverage(true)
  }, [manualAverageScore])

  const saveAverage = useCallback(async () => {
    if (averageSaving) return
    const next = averageInput === 'auto' ? null : Number(averageInput)
    if (next !== null && (!Number.isFinite(next) || next < 0 || next > 9 || !Number.isInteger(next * 2))) {
      setAverageError('请选择 0 到 9 之间的 0.5 分档')
      return
    }
    setAverageSaving(true)
    setAverageError(null)
    try {
      await updateManualAverageScore(next)
      setEditingAverage(false)
    } catch (err) {
      setAverageError(err instanceof Error ? err.message : '保存失败，请重试')
    } finally {
      setAverageSaving(false)
    }
  }, [averageInput, averageSaving, updateManualAverageScore])

  if (!userId) return null

  return (
    <section className="dashboard-panel membership-account-settings">
      <header className="membership-account-header"><h2>账号设置</h2><LogoutButton /></header>
      <div className="settings-account-row">
        <span>{emailDisplay}</span>
        <a href="/forgot-password?change=1">重设密码</a>
        <a href="/settings">账号与隐私</a>
      </div>

      <div className="account-average-setting">
        <div className="account-average-copy">
          <span className="account-setting-icon">
            <MaterialIcon name="monitoring" size={20} />
          </span>
          <div>
            <strong>学习分析平均分</strong>
            <p>
              {manualAverageScore === null
                ? '当前按真实批改记录自动计算'
                : `当前手动设为 ${manualAverageScore.toFixed(1)} 分`}
            </p>
          </div>
        </div>

        {editingAverage ? (
          <div className="account-average-editor">
            <label htmlFor="manual-average-score">平均分显示方式</label>
            <select
              id="manual-average-score"
              value={averageInput}
              disabled={averageSaving}
              onChange={(event) => {
                setAverageInput(event.target.value)
                setAverageError(null)
              }}
            >
              <option value="auto">自动（跟随真实批改）</option>
              {AVERAGE_SCORE_OPTIONS.map((score) => (
                <option key={score} value={String(score)}>{score.toFixed(1)} 分</option>
              ))}
            </select>
            {averageError ? <span className="account-setting-error" role="alert">{averageError}</span> : null}
            <div className="account-average-actions">
              <button
                className="ui-secondary-button"
                type="button"
                disabled={averageSaving}
                onClick={() => {
                  setEditingAverage(false)
                  setAverageError(null)
                }}
              >
                取消
              </button>
              <button className="ui-primary-button" type="button" disabled={averageSaving} onClick={() => void saveAverage()}>
                {averageSaving ? '同步中…' : '保存并同步'}
              </button>
            </div>
          </div>
        ) : (
          <button className="ui-secondary-button" type="button" onClick={startAverageEditing}>
            <MaterialIcon name="tune" size={16} />
            调整平均分
          </button>
        )}
      </div>

      <p className="account-average-note">
        手动分数会同步到当前账号的学习分析；恢复“自动”后，将重新使用批改记录计算。
      </p>

    </section>
  )
}
