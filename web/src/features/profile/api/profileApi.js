import { apiRequest } from "../../../shared/api/apiClient.js";
import { mapProfile, toProfilePatch } from "../model/profileMappers.js";

const PROFILE_PATH = "/api/v1/users/me";

export const getProfile = async (signal) =>
  mapProfile(await apiRequest(PROFILE_PATH, { signal }));

export const updateProfile = async (profilePatch, signal) =>
  mapProfile(
    await apiRequest(PROFILE_PATH, {
      method: "PATCH",
      body: toProfilePatch(profilePatch),
      signal,
    })
  );
