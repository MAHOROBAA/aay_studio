import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Button from '../components/common/Button/Button'
import Stepper from '../components/common/Stepper/Stepper'
import { useCreateGenerationMeta } from '../router/createFlow'
import { CURRENT_CREDIT_BALANCE } from '../mocks/credit'
import { trackCreditSpent, trackVideoCreationCompleted, trackVideoCreationFailed } from '../lib/analytics'
import { generateSceneImage, getSceneVideoJob, renderContent, requestSceneVideo } from '../lib/aiApi'
import styles from './CreateGeneratingPage.module.scss'

const REQUIRED_CREDIT = 24

const STATUS_LABELS = ['장면 이미지 생성', '영상 변환', '오디오 적용', '최종 영상 합성']

// 실제 생성 상태 조회 API 연동 전까지 쓰는 목업 완료 기준(경과 시간). scenes 데이터가 없는
// 자유 영상 플로우 등 실제 오케스트레이션을 돌릴 수 없는 경우의 폴백으로만 쓰인다.
const MOCK_GENERATION_DURATION_MS = 3000

const POLL_INTERVAL_MS = 3000

function CreateGeneratingPage() {
  const navigate = useNavigate()
  const { flow, duration, ratio, retryCount, startedAt, scenes, characterReferenceObjectKeys } =
    useCreateGenerationMeta()
  const hasRealScenes = Boolean(scenes && scenes.length > 0)

  // startedAt을 라우터 state로 이어받아 진행 기준 시각을 고정한다. 상대 시간(setTimeout)에만
  // 의존하면 화면을 벗어났다 돌아왔을 때(리마운트) 진행률이 처음부터 다시 시작돼 버린다.
  const [generationStartedAt] = useState(() => startedAt ?? Date.now())
  const [isComplete, setComplete] = useState(
    () => !hasRealScenes && Date.now() - generationStartedAt >= MOCK_GENERATION_DURATION_MS,
  )
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [finalVideoUrl, setFinalVideoUrl] = useState<string | undefined>(undefined)
  const [completedSteps, setCompletedSteps] = useState(0)
  const hasStartedRef = useRef(false)

  const totalSteps = hasRealScenes ? (scenes?.length ?? 0) * 2 + 1 : 1
  const progressPercent = isComplete ? 100 : Math.min(99, Math.round((completedSteps / totalSteps) * 100))

  function handleComplete(videoUrl?: string) {
    setFinalVideoUrl(videoUrl)
    setComplete(true)
    trackVideoCreationCompleted({ creationMethod: flow, duration, creditAmount: REQUIRED_CREDIT, retryCount })
    trackCreditSpent({
      actionType: 'video_creation',
      creditAmount: REQUIRED_CREDIT,
      balanceAfter: CURRENT_CREDIT_BALANCE - REQUIRED_CREDIT,
    })
  }

  function handleFailure(message: string) {
    setErrorMessage(message)
    trackVideoCreationFailed()
  }

  // 실제 장면 데이터가 있는 스토리 플로우: 장면 이미지 생성 → 장면 영상 생성 → 폴링 → 최종 렌더.
  useEffect(() => {
    if (!hasRealScenes || hasStartedRef.current) {
      return
    }
    hasStartedRef.current = true

    let cancelled = false

    async function run() {
      try {
        const sceneImageObjectKeys: string[] = []
        for (const scene of scenes ?? []) {
          const image = await generateSceneImage(scene.description, characterReferenceObjectKeys)
          sceneImageObjectKeys.push(image.objectKey)
          if (cancelled) return
          setCompletedSteps((prev) => prev + 1)
        }

        const jobIds: string[] = []
        for (let i = 0; i < (scenes?.length ?? 0); i += 1) {
          const job = await requestSceneVideo((scenes ?? [])[i].description, sceneImageObjectKeys[i])
          jobIds.push(job.jobId)
          if (cancelled) return
          setCompletedSteps((prev) => prev + 1)
        }

        const sceneVideoObjectKeys = await pollUntilDone(jobIds)
        if (cancelled) return

        const rendered = await renderContent(sceneVideoObjectKeys)
        if (cancelled) return
        if (rendered.status !== 'SUCCEEDED') {
          handleFailure(rendered.errorMessage ?? '영상 합성에 실패했어요.')
          return
        }
        setCompletedSteps((prev) => prev + 1)
        handleComplete(rendered.downloadUrl)
      } catch (error) {
        if (!cancelled) {
          handleFailure(error instanceof Error ? error.message : '영상 생성에 실패했어요.')
        }
      }
    }

    async function pollUntilDone(jobIds: string[]): Promise<string[]> {
      const objectKeys = new Array<string | undefined>(jobIds.length)
      while (!cancelled) {
        const summaries = await Promise.all(jobIds.map((jobId) => getSceneVideoJob(jobId)))
        const failed = summaries.find((summary) => summary.status === 'FAILED')
        if (failed) {
          throw new Error(failed.errorMessage ?? '장면 영상 생성에 실패했어요.')
        }
        summaries.forEach((summary, index) => {
          if (summary.status === 'SUCCEEDED') {
            objectKeys[index] = summary.objectKey
          }
        })
        if (objectKeys.every((objectKey) => Boolean(objectKey))) {
          return objectKeys as string[]
        }
        await new Promise((resolve) => window.setTimeout(resolve, POLL_INTERVAL_MS))
      }
      return objectKeys as string[]
    }

    run()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasRealScenes])

  // scenes 데이터가 없는 폴백(자유 플로우 등): 실제 생성 상태 조회 API 연동 전까지 쓰는 mock 타이머.
  useEffect(() => {
    if (hasRealScenes || isComplete) {
      return
    }

    function checkElapsed() {
      if (Date.now() - generationStartedAt < MOCK_GENERATION_DURATION_MS) {
        return
      }
      handleComplete(undefined)
    }

    // 백그라운드 탭에서는 setInterval도 지연될 수 있지만, 절대 시각(generationStartedAt)
    // 기준으로 경과 시간을 검사하므로 탭이 다시 활성화되는 즉시 완료 처리된다.
    const interval = window.setInterval(checkElapsed, 250)
    return () => window.clearInterval(interval)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasRealScenes, generationStartedAt, isComplete])

  function handleRetry() {
    navigate('/create/generating', {
      state: {
        flow,
        duration,
        ratio,
        scenes,
        characterReferenceObjectKeys,
        retryCount: retryCount + 1,
        startedAt: Date.now(),
      },
    })
  }

  function handleNext() {
    navigate('/create/review', {
      state: { flow, duration, ratio, retryCount, scenes, characterReferenceObjectKeys, videoUrl: finalVideoUrl },
    })
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.heading}>Aaaay! 영상을 만들고 있어요.</h1>

      {flow === 'free' && <Stepper current={3} />}

      <div className={styles.progress}>
        <p className={styles.progressLabel}>전체 진행률</p>
        <p className={styles.progressLabel}>{progressPercent}%</p>
        <div className={styles.progressTrack}>
          <div className={styles.progressFill} style={{ width: `${progressPercent}%` }} />
        </div>
      </div>

      <div className={styles.status}>
        <p className={styles.statusTitle}>현재 작업 상태</p>
        <div className={styles.statusList}>
          {STATUS_LABELS.map((label) => (
            <div key={label} className={styles.statusItem}>
              {isComplete ? (
                <svg className={styles.statusIcon} viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.2" />
                  <path
                    d="M5 8.2L7 10.2L11 6"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <svg
                  className={[styles.statusIcon, styles.statusIconPending].join(' ')}
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle
                    cx="8"
                    cy="8"
                    r="6.5"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeDasharray="30 10"
                  />
                </svg>
              )}
              <p>{label}</p>
            </div>
          ))}
        </div>
      </div>

      <div className={styles.estimate}>
        <p className={styles.estimateLabel}>예상 남은 시간</p>
        <p className={styles.estimateValue}>{isComplete ? '0초' : '2분 35초'}</p>
      </div>

      <p className={styles.hint}>
        {errorMessage ? `생성에 실패했어요. ${errorMessage}` : '다른 화면으로 이동해도 생성은 계속됩니다.'}
      </p>

      <div className={styles.actions}>
        {errorMessage ? (
          <Button type="button" onClick={handleRetry}>
            다시 시도
          </Button>
        ) : (
          <Button type="button" disabled={!isComplete} onClick={handleNext}>
            다음 →
          </Button>
        )}
      </div>
    </div>
  )
}

export default CreateGeneratingPage
