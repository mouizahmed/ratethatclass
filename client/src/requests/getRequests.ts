import { Course, Department, Professor, RequestedUniversity, University } from '@/types/university';
import { Review } from '@/types/review';
import { ApiResponse, PaginatedResponse, PaginationMeta } from '@/types/api';
import { handleApiError } from '@/lib/api-utils';
import { encodeCourseId } from '@/lib/url';

interface ApiServiceBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

async function apiGet<T>(path: string, options?: { credentials?: RequestCredentials }): Promise<ApiResponse<T>> {
  const baseUrl = process.env.NEXT_PUBLIC_URL || 'https://api.ratethatclass.com';
  const url = `${baseUrl}${path}`;

  let response: Response;
  if (typeof window === 'undefined') {
    let apiBinding: ApiServiceBinding | undefined;
    try {
      const { getCloudflareContext } = await import('@opennextjs/cloudflare');
      const ctx = await getCloudflareContext({ async: true });
      apiBinding = (ctx?.env as { API?: ApiServiceBinding } | undefined)?.API;
    } catch {
      apiBinding = undefined;
    }

    response = apiBinding
      ? await apiBinding.fetch(new URL(path, 'https://api.ratethatclass.com'))
      : await fetch(url);
  } else {
    response = await fetch(url, {
      credentials: options?.credentials,
    });
  }

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    try {
      const errBody = (await response.json()) as { message?: string };
      if (errBody?.message) message = errBody.message;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(message);
  }

  return (await response.json()) as ApiResponse<T>;
}

export async function getUniversities(): Promise<University[]> {
  try {
    const body = await apiGet<University[]>('/university');
    if (!body.success) {
      throw new Error(body.message || 'Failed to retrieve universities');
    }
    return body.data;
  } catch (error) {
    handleApiError(error, 'Failed to retrieve universities');
  }
}

export async function getRequestedUniversities(): Promise<RequestedUniversity[]> {
  try {
    const body = await apiGet<RequestedUniversity[]>('/university/requests', { credentials: 'include' });
    if (!body.success) {
      throw new Error(body.message || 'Failed to retrieve requested universities');
    }
    return body.data;
  } catch (error) {
    handleApiError(error, 'Failed to retrieve requested universities');
  }
}

export async function getUniversity(universityName: string): Promise<University> {
  try {
    const body = await apiGet<University>(`/university/by-name/${universityName}`);
    if (!body.success || !body.data.university_id) {
      return {} as University;
    }
    return body.data;
  } catch (error) {
    console.log(error);
    return {} as University;
  }
}

export async function getDepartmentsByUniversityId(
  universityId: string,
  search?: string,
  sortBy?: string,
  sortOrder?: 'asc' | 'desc'
): Promise<Department[]> {
  try {
    let path = `/department/by-university-id/${universityId}`;
    const params = new URLSearchParams();
    if (search) {
      params.append('search', search);
    }
    if (sortBy) {
      params.append('sort_by', sortBy);
    }
    if (sortOrder) {
      params.append('sort_order', sortOrder);
    }
    if (params.toString()) {
      path += `?${params.toString()}`;
    }
    const body = await apiGet<Department[]>(path);
    if (!body.success) {
      throw new Error(body.message || 'Failed to retrieve departments');
    }
    return body.data;
  } catch (error) {
    handleApiError(error, 'Failed to retrieve departments');
  }
}

export async function getCoursesByUniversityId(
  universityId: string,
  page: number,
  limit: number,
  search?: string,
  departmentId?: string,
  sortBy?: string,
  sortOrder?: 'asc' | 'desc'
): Promise<PaginatedResponse<Course>> {
  let path = `/course/by-university-id/${universityId}?page=${page}&limit=${limit}`;
  if (search) {
    path += `&search=${encodeURIComponent(search)}`;
  }
  if (departmentId) {
    path += `&department_id=${encodeURIComponent(departmentId)}`;
  }
  if (sortBy) {
    path += `&sort_by=${encodeURIComponent(sortBy)}`;
  }
  if (sortOrder) {
    path += `&sort_order=${encodeURIComponent(sortOrder)}`;
  }
  try {
    const body = await apiGet<Course[]>(path);
    if (!body.success) {
      throw new Error(body.message || 'Failed to retrieve courses');
    }
    return {
      data: body.data,
      meta: body.meta as PaginationMeta,
    };
  } catch (error) {
    handleApiError(error, 'Failed to retrieve courses');
  }
}

export async function getProfessorsByCourseId(courseId: string): Promise<Professor[]> {
  try {
    const body = await apiGet<Professor[]>(`/professor/by-course-id/${courseId}`);
    if (!body.success) {
      throw new Error(body.message || 'Failed to retrieve professors');
    }
    return body.data;
  } catch (error) {
    handleApiError(error, 'Failed to retrieve professors');
  }
}

export async function getCourseByCourseTag(universityId: string, courseTag: string): Promise<Course> {
  try {
    const body = await apiGet<Course>(
      `/course/by-university-id/${universityId}/by-tag/${encodeCourseId(courseTag)}`
    );
    if (!body.success || !body.data.course_id) {
      return {} as Course;
    }
    return body.data;
  } catch (error) {
    console.log(error);
    return {} as Course;
  }
}

export async function getReviewsByCourseId(
  courseId: string,
  page?: number,
  limit?: number,
  professorId?: string,
  term?: string,
  deliveryMethod?: string,
  sortBy?: string,
  sortOrder?: 'asc' | 'desc'
): Promise<PaginatedResponse<Review>> {
  try {
    let path = `/review/by-course-id/${courseId}`;
    if (page !== undefined) {
      path += `?page=${page}&limit=${limit || 10}`;
      if (professorId) {
        path += `&professor_id=${encodeURIComponent(professorId)}`;
      }
      if (term) {
        path += `&term=${encodeURIComponent(term)}`;
      }
      if (deliveryMethod) {
        path += `&delivery_method=${encodeURIComponent(deliveryMethod)}`;
      }
      if (sortBy) {
        path += `&sort_by=${encodeURIComponent(sortBy)}`;
      }
      if (sortOrder) {
        path += `&sort_order=${encodeURIComponent(sortOrder)}`;
      }
    }
    const body = await apiGet<Review[]>(path);
    if (!body.success) {
      throw new Error(body.message || 'Failed to retrieve reviews');
    }
    return {
      data: body.data,
      meta: body.meta as PaginationMeta,
    };
  } catch (error) {
    handleApiError(error, 'Failed to retrieve reviews');
  }
}
