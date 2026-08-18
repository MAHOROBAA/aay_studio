import { supabase } from './supabaseClient'

async function authorizedFetch(path: string, init?: RequestInit): Promise<Response> {
  const { data } = await supabase.auth.getSession()
  const accessToken = data.session?.access_token
  if (!accessToken) {
    throw new Error('로그인이 필요합니다.')
  }

  const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
      Authorization: `Bearer ${accessToken}`,
    },
  })
  if (!response.ok) {
    throw new Error(`요청이 실패했어요. (status=${response.status})`)
  }
  return response
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await authorizedFetch(path, { method: 'POST', body: JSON.stringify(body) })
  return (await response.json()) as T
}

export type WorldResult = {
  name: string
  shortDescription: string
  description: string
  timeBackground: string
  spaceBackground: string
  rules: string
  restrictions: string
}

export type StorySceneDraft = {
  order: number
  description: string
  dialogue: string
  duration: number
}

export type StoryResult = {
  title: string
  summary: string
  scenes: StorySceneDraft[]
}

export type GeneratedImageResult = {
  objectKey: string
  downloadUrl: string
}

export type GenerationJobStatus = 'PENDING' | 'QUEUED' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED'

export type GenerationJobSummary = {
  jobId: string
  status: GenerationJobStatus
  errorMessage?: string
  downloadUrl?: string
  objectKey?: string
}

export type RenderContentResult = {
  contentId: string
  status: 'SUCCEEDED' | 'FAILED'
  downloadUrl?: string
  errorMessage?: string
}

export function generateWorld(prompt: string): Promise<WorldResult> {
  return postJson('/ai/worlds/generate', { prompt })
}

export function generateStory(prompt: string, worldContext?: string): Promise<StoryResult> {
  return postJson('/ai/stories/generate', { prompt, worldContext })
}

export async function requestUploadUrl(
  path: string,
  contentType: string,
): Promise<{ objectKey: string; uploadUrl: string }> {
  return postJson('/storage/upload-url', { path, contentType })
}

export async function uploadFileToR2(uploadUrl: string, file: File): Promise<void> {
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    body: file,
    headers: { 'Content-Type': file.type },
  })
  if (!response.ok) {
    throw new Error(`이미지 업로드에 실패했어요. (status=${response.status})`)
  }
}

export function generateCharacterImage(
  prompt: string,
  referenceImageKey?: string,
): Promise<GeneratedImageResult> {
  return postJson('/ai/characters/generate-image', { prompt, referenceImageKey })
}

export function generateSceneImage(
  prompt: string,
  referenceImageKeys?: string[],
): Promise<GeneratedImageResult> {
  return postJson('/ai/scenes/generate-image', { prompt, referenceImageKeys })
}

export function requestSceneVideo(
  prompt: string,
  referenceImageKey?: string,
): Promise<{ jobId: string; status: GenerationJobStatus }> {
  return postJson('/ai/videos/generate', { prompt, referenceImageKey })
}

export async function getSceneVideoJob(jobId: string): Promise<GenerationJobSummary> {
  const response = await authorizedFetch(`/ai/videos/jobs/${jobId}`)
  return (await response.json()) as GenerationJobSummary
}

export function renderContent(sceneObjectKeys: string[]): Promise<RenderContentResult> {
  return postJson('/ai/contents/render', { sceneObjectKeys })
}
