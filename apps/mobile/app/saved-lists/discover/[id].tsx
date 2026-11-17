import { CommentsBottomSheet } from "@/components/common";
import AppBottomSheet from "@/components/common/AppBottomSheet";
import Avatar from "@/components/common/Avatar";
import Text from "@/components/common/AppText";
import DirectionalIcon from "@/components/common/icons/DirectionalIcon";
import TextInput from "@/components/common/inputs/AppTextInput";
import Tabs from "@/components/common/Tabs";
import PostOptionsBottomSheet from "@/components/chats/PostOptionsBottomSheet";
import SharePostBottomSheet from "@/components/chats/share/SharePostBottomSheet";
import ContentFeed from "@/components/posts/content/ContentFeed";
import MapRestaurantListCard from "@/components/restaurants/MapRestaurantListCard";
import RestaurantBadge from "@/components/restaurants/RestaurantBadge";
import RestaurantStats from "@/components/restaurants/RestaurantStats";
import { useActiveCountry } from "@/contexts/ActiveCountryContext";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useToast } from "@/contexts/ToastContext";
import {
  updatePostInFeedCache,
  updateRestaurantStatusInFeedCache,
  useAreaFeed,
} from "@/hooks/useFeed";
import { api } from "@/lib/api";
import { AppAlert as Alert } from "@/lib/appAlert";
import { getFreshDeviceLocation } from "@/lib/currentLocation";
import { mergeRestaurantSearchResults } from "@/lib/restaurantSearchResults";
import type { PlaceListDetail, Restaurant, SelectedRestaurant } from "@rpik/types";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQueryClient } from "@tanstack/react-query";
import { BottomSheetView } from "@gorhom/bottom-sheet";
import Mapbox from "@rnmapbox/maps";
import { router, useLocalSearchParams } from "expo-router";
import {
  BedIcon,
  CalendarBlankIcon,
  CheckIcon,
  CrosshairIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
  NavigationArrowIcon,
  PencilSimpleIcon,
  PlusIcon,
  StorefrontIcon,
  XIcon,
} from "phosphor-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, FlatList, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

Mapbox.setAccessToken(process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN ?? "");

type DiscoveryMode = "FEED" | "MAP" | "LIST";

export default function DiscoverListPlacesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation("common");
  const { isDark } = useAppTheme();
  const { activeCountry } = useActiveCountry();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const camera = useRef<Mapbox.Camera>(null);
  const [list, setList] = useState<PlaceListDetail | null>(null);
  const [mode, setMode] = useState<DiscoveryMode>("FEED");
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [feedHeight, setFeedHeight] = useState(0);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [sharePostId, setSharePostId] = useState<string | null>(null);
  const [optionsPostId, setOptionsPostId] = useState<string | null>(null);
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeSearchResults, setPlaceSearchResults] = useState<SelectedRestaurant[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [addingPlaceKey, setAddingPlaceKey] = useState<string | null>(null);
  const [addedGooglePlaceIds, setAddedGooglePlaceIds] = useState<Set<string>>(
    new Set(),
  );
  const [stayInfoOpen, setStayInfoOpen] = useState(false);
  const [selectedMapPlace, setSelectedMapPlace] =
    useState<SelectedRestaurant | null>(null);

  async function returnToMyLocation() {
    try {
      const location = await getFreshDeviceLocation();
      if (!location) return;
      camera.current?.setCamera({
        centerCoordinate: [
          location.coords.longitude,
          location.coords.latitude,
        ],
        zoomLevel: 14,
        animationDuration: 600,
        animationMode: "flyTo",
      });
    } catch (error) {
      console.error("Could not return to current location", error);
    }
  }

  useEffect(() => {
    if (!id) return;
    void AsyncStorage.getItem(`trip-discovery-mode.${id}`).then((stored) => {
      if (stored === "FEED" || stored === "MAP" || stored === "LIST") setMode(stored);
    });
    void api.placeLists.get(id).then((value) => {
      setList(value);
      setSavedIds(new Set(value.items.map((item) => item.restaurant.id)));
    });
  }, [id]);

  useEffect(() => {
    if (!id) return;
    void AsyncStorage.setItem(`trip-discovery-mode.${id}`, mode);
  }, [id, mode]);

  const isRegularFolder = Boolean(list && !list.eventType);
  const activeCountryBounds = useMemo(
    () =>
      activeCountry?.viewport
        ? {
            south: activeCountry.viewport.southwest[1],
            west: activeCountry.viewport.southwest[0],
            north: activeCountry.viewport.northeast[1],
            east: activeCountry.viewport.northeast[0],
          }
        : null,
    [activeCountry],
  );
  const discoveryLatitude = isRegularFolder
    ? activeCountry?.latitude
    : list?.stayLocation?.latitude ?? list?.eventLocationLatitude;
  const discoveryLongitude = isRegularFolder
    ? activeCountry?.longitude
    : list?.stayLocation?.longitude ?? list?.eventLocationLongitude;
  const discoveryCountryCode = isRegularFolder
    ? activeCountry?.code
    : list?.destinationCountryCode;
  const discoveryBounds = isRegularFolder
    ? activeCountryBounds
    : list?.destinationBounds;

  useEffect(() => {
    if (!list) return;
    if (isRegularFolder && !discoveryCountryCode) return;
    if (
      !isRegularFolder &&
      (discoveryLatitude == null || discoveryLongitude == null)
    ) {
      return;
    }
    void api.restaurants
      .discoverForMap({
        ...(discoveryLatitude != null && discoveryLongitude != null
          ? {
              latitude: discoveryLatitude,
              longitude: discoveryLongitude,
            }
          : {}),
        radiusKm: isRegularFolder
          ? undefined
          : discoveryBounds
            ? undefined
            : 40,
        limit: isRegularFolder ? 2_000 : 200,
        countryCode: discoveryCountryCode ?? undefined,
        ...(discoveryBounds ?? {}),
      })
      .then(setRestaurants)
      .catch(() => setRestaurants([]));
  }, [
    discoveryBounds,
    discoveryCountryCode,
    discoveryLatitude,
    discoveryLongitude,
    isRegularFolder,
    list,
  ]);

  useEffect(() => {
    const query = placeQuery.trim();
    if ((mode !== "MAP" && mode !== "LIST") || query.length < 2) return;
    let active = true;
    const timeout = setTimeout(() => {
      setSearchingPlaces(true);
      void api.restaurants
        .search(query, {
          ...(discoveryLatitude != null && discoveryLongitude != null
            ? {
                latitude: discoveryLatitude,
                longitude: discoveryLongitude,
              }
            : {}),
          languageCode: i18n.resolvedLanguage ?? i18n.language,
          countryCode: discoveryCountryCode ?? undefined,
        })
        .then((response) => {
          if (active) {
            setPlaceSearchResults(
              mergeRestaurantSearchResults(response, query),
            );
          }
        })
        .catch(() => {
          if (active) setPlaceSearchResults([]);
        })
        .finally(() => {
          if (active) setSearchingPlaces(false);
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [
    discoveryCountryCode,
    discoveryLatitude,
    discoveryLongitude,
    i18n.language,
    i18n.resolvedLanguage,
    mode,
    placeQuery,
  ]);

  const area = list &&
    ((isRegularFolder && discoveryCountryCode) ||
      (discoveryLatitude != null && discoveryLongitude != null))
      ? {
          id: isRegularFolder
            ? `${list.id}:${discoveryCountryCode}`
            : list.id,
          latitude: discoveryLatitude ?? undefined,
          longitude: discoveryLongitude ?? undefined,
          radiusKm: isRegularFolder ? null : discoveryBounds ? 200 : 40,
          countryCode: discoveryCountryCode,
          bounds: discoveryBounds,
        }
      : null;
  const feed = useAreaFeed("CONTENT", area);
  const posts = useMemo(
    () => feed.data?.pages.flatMap((page) => page.items) ?? [],
    [feed.data],
  );

  async function addToTrip(restaurantId: string, sourcePostId?: string) {
    if (!id) return false;
    try {
      const updatedList = await api.placeLists.addRestaurant(
        id,
        restaurantId,
        sourcePostId,
      );
      setList(updatedList);
      setSavedIds(
        new Set(updatedList.items.map((item) => item.restaurant.id)),
      );
      updateRestaurantStatusInFeedCache(queryClient, restaurantId, {
        wantToTry: true,
      });
      showToast(
        t("placeAddedToFolder", {
          name: list?.name ?? t("savedPlaces"),
        }),
        { kind: "success" },
      );
      return true;
    } catch {
      Alert.alert(t("savePlaceError"));
      return false;
    }
  }

  function searchResultKey(item: SelectedRestaurant) {
    return item.source === "FINDEAT"
      ? `rpik-${item.restaurant.id}`
      : `google-${item.googlePlaceId}`;
  }

  async function addSearchResult(item: SelectedRestaurant) {
    const key = searchResultKey(item);
    if (addingPlaceKey) return;
    setAddingPlaceKey(key);
    try {
      const restaurant =
        item.source === "FINDEAT"
          ? item.restaurant
          : await api.restaurants.fromGoogle({
              name: item.name,
              address: item.address,
              latitude: item.latitude,
              longitude: item.longitude,
              googlePlaceId: item.googlePlaceId,
              listId: id,
            });
      const added = await addToTrip(restaurant.id);
      if (!added) return;
      if (item.source === "GOOGLE") {
        setAddedGooglePlaceIds((current) =>
          new Set(current).add(item.googlePlaceId),
        );
      }
      setRestaurants((current) =>
        current.some((existing) => existing.id === restaurant.id)
          ? current
          : [...current, restaurant],
      );
    } catch {
      showToast(t("savePlaceError"), { kind: "error" });
    } finally {
      setAddingPlaceKey(null);
    }
  }

  function selectMapPlace(item: SelectedRestaurant) {
    const restaurant =
      item.source === "FINDEAT" ? item.restaurant : item;
    setStayInfoOpen(false);
    setSelectedMapPlace(item);

    if (restaurant.latitude != null && restaurant.longitude != null) {
      camera.current?.setCamera({
        centerCoordinate: [restaurant.longitude, restaurant.latitude],
        zoomLevel: 15,
        padding: {
          paddingTop: 60,
          paddingRight: 32,
          paddingBottom: 280,
          paddingLeft: 32,
        },
        animationDuration: 500,
      });
    }

    if (item.source !== "FINDEAT") return;
    const restaurantId = item.restaurant.id;
    void api.restaurants
      .get(restaurantId)
      .then((details) => {
        setSelectedMapPlace((current) =>
          current?.source === "FINDEAT" &&
          current.restaurant.id === restaurantId
            ? {
                source: "FINDEAT",
                restaurant: {
                  ...details,
                  userRestaurant:
                    item.restaurant.userRestaurant ?? details.userRestaurant,
                },
              }
            : current,
        );
      })
      .catch((error: unknown) => {
        console.error("Could not load restaurant preview", error);
      });
  }

  function renderPlaceSearchResult(item: SelectedRestaurant) {
    const restaurant =
      item.source === "FINDEAT" ? item.restaurant : item;
    const key = searchResultKey(item);
    const added =
      item.source === "FINDEAT"
        ? savedIds.has(item.restaurant.id)
        : addedGooglePlaceIds.has(item.googlePlaceId);
    const latitude =
      item.source === "FINDEAT" ? item.restaurant.latitude : item.latitude;
    const longitude =
      item.source === "FINDEAT" ? item.restaurant.longitude : item.longitude;

    return (
      <View className="flex-row items-center border-b border-gray-100 px-3 py-3 dark:border-gray-800">
        <TouchableOpacity
          activeOpacity={0.75}
          disabled={mode !== "MAP" || latitude == null || longitude == null}
          onPress={() => {
            if (latitude == null || longitude == null) return;
            camera.current?.setCamera({
              centerCoordinate: [longitude, latitude],
              zoomLevel: 15,
              animationDuration: 500,
            });
          }}
          className="min-w-0 flex-1 flex-row items-center"
        >
          <Avatar
            uri={item.source === "FINDEAT" ? item.restaurant.logoUrl : null}
            username={restaurant.name}
            fallbackType="restaurant"
            size={44}
          />
          <View className="ml-3 min-w-0 flex-1">
            <Text numberOfLines={1} className="font-bold text-black dark:text-white">
              {restaurant.name}
            </Text>
            {restaurant.address || restaurant.city ? (
              <Text numberOfLines={1} className="mt-1 text-xs text-gray-500">
                {[restaurant.address, restaurant.city].filter(Boolean).join(", ")}
              </Text>
            ) : null}
            {item.source === "GOOGLE" ? (
              <Text className="mt-1 text-[10px] font-bold text-amber-600 dark:text-amber-300">
                New to Rpik
              </Text>
            ) : null}
          </View>
        </TouchableOpacity>
        <TouchableOpacity
          disabled={added || addingPlaceKey === key}
          onPress={() => void addSearchResult(item)}
          className={`ml-3 h-10 w-10 items-center justify-center rounded-full ${added ? "bg-green-100 dark:bg-green-950" : "bg-amber-100 dark:bg-amber-950"}`}
        >
          {addingPlaceKey === key ? (
            <ActivityIndicator size="small" color="#D97706" />
          ) : added ? (
            <CheckIcon size={18} color="#16A34A" weight="bold" />
          ) : (
            <PlusIcon size={18} color="#D97706" weight="bold" />
          )}
        </TouchableOpacity>
      </View>
    );
  }

  async function toggleLike(postId: string, isLiked: boolean) {
    updatePostInFeedCache(queryClient, (post) =>
      post.id === postId
        ? {
            ...post,
            isLiked: !isLiked,
            likesCount: Math.max(0, post.likesCount + (isLiked ? -1 : 1)),
          }
        : post,
    );
    try {
      await api.posts.toggleLike(postId, isLiked);
    } catch {
      await feed.refetch();
    }
  }

  async function deletePost(postId: string) {
    try {
      await api.posts.delete(postId);
      updatePostInFeedCache(queryClient, (post) =>
        post.id === postId ? null : post,
      );
      return true;
    } catch {
      return false;
    }
  }

  function updateCount(postId: string, field: "commentsCount" | "sharesCount") {
    updatePostInFeedCache(queryClient, (post) =>
      post.id === postId
        ? { ...post, [field]: (post[field] ?? 0) + 1 }
        : post,
    );
  }

  const selectedPreview = selectedMapPlace
    ? selectedMapPlace.source === "FINDEAT"
      ? selectedMapPlace.restaurant
      : selectedMapPlace
    : null;
  const selectedPreviewRestaurant =
    selectedMapPlace?.source === "FINDEAT"
      ? selectedMapPlace.restaurant
      : null;
  const selectedReviews =
    selectedPreviewRestaurant?.posts?.filter((post) => post.type === "REVIEW") ??
    [];
  const selectedRatings = selectedReviews
    .map((post) => post.rating)
    .filter((rating): rating is number => rating != null);
  const selectedAverageRating =
    selectedPreviewRestaurant?.averageRating ??
    (selectedRatings.length > 0
      ? selectedRatings.reduce((total, rating) => total + rating, 0) /
        selectedRatings.length
      : null);
  const selectedMapPlaceKey = selectedMapPlace
    ? searchResultKey(selectedMapPlace)
    : null;
  const selectedMapPlaceAdded = selectedMapPlace
    ? selectedMapPlace.source === "FINDEAT"
      ? savedIds.has(selectedMapPlace.restaurant.id)
      : addedGooglePlaceIds.has(selectedMapPlace.googlePlaceId)
    : false;

  const background = isDark ? "#0B0B0A" : "#FBFAF8";
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: background }}>
      <View className="h-14 flex-row items-center px-4">
        <TouchableOpacity onPress={() => router.back()} className="h-11 w-11 items-center justify-center">
          <DirectionalIcon direction="back" variant="arrow" size={24} color={isDark ? "#FAF9F6" : "#171717"} />
        </TouchableOpacity>
        <View className="min-w-0 flex-1 items-center">
          <Text numberOfLines={1} className="text-lg font-bold text-black dark:text-white">{list?.name ?? t("addPlaces")}</Text>
          {isRegularFolder && activeCountry?.name ? (
            <Text numberOfLines={1} className="text-xs text-gray-500">
              {activeCountry.name}
            </Text>
          ) : list?.eventLocation ? (
            <Text numberOfLines={1} className="text-xs text-gray-500">
              {list.eventLocation}
            </Text>
          ) : null}
        </View>
        <View className="h-11 w-11" />
      </View>

      <Tabs
        activeTab={mode}
        onChange={(nextMode) => {
          setSelectedMapPlace(null);
          setMode(nextMode);
        }}
        tabs={[
          { label: "Feed", value: "FEED" },
          { label: "Map", value: "MAP" },
          { label: "List", value: "LIST" },
        ]}
      />

      {mode === "MAP" || mode === "LIST" ? (
        <View className="px-4 pb-3 pt-2">
          <TextInput
            value={placeQuery}
            onChangeText={(value) => {
              setPlaceQuery(value);
              if (value.trim().length < 2) {
                setPlaceSearchResults([]);
                setSearchingPlaces(false);
              }
            }}
            placeholder="Search restaurants"
            autoCorrect={false}
            returnKeyType="search"
            className="h-12 border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900"
            style={{ height: 48, paddingVertical: 0 }}
            leftIcon={<MagnifyingGlassIcon size={19} color="#9CA3AF" />}
            rightIcon={
              searchingPlaces ? (
                <ActivityIndicator size="small" color="#D97706" />
              ) : undefined
            }
          />
        </View>
      ) : null}

      {mode === "FEED" ? (
        <View
          className="flex-1"
          onLayout={(event) => setFeedHeight(event.nativeEvent.layout.height)}
        >
          {feedHeight > 0 ? (
            <ContentFeed
              posts={posts}
              height={feedHeight}
              refreshing={feed.isRefetching && !feed.isFetchingNextPage}
              onRefresh={() => void feed.refetch()}
              onEndReached={() => {
                if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
              }}
              loadingMore={feed.isFetchingNextPage}
              loading={feed.isPending || !list}
              onToggleLike={(postId, liked) => void toggleLike(postId, liked)}
              onOpenComments={setSelectedPostId}
              onToggleWantToTry={(postId, restaurantId) => void addToTrip(restaurantId, postId)}
              useExternalBookmarkHandler
              externalSavedRestaurantIds={savedIds}
              onDeletePost={(postId) => void deletePost(postId)}
              onOpenSharePost={setSharePostId}
              onOpenPostOptions={setOptionsPostId}
            />
          ) : null}
        </View>
      ) : mode === "MAP" ? (
        <View className="flex-1">
          <Mapbox.MapView
            style={{ flex: 1 }}
            styleURL={isDark ? Mapbox.StyleURL.Dark : Mapbox.StyleURL.Street}
          >
            <Mapbox.Camera
              ref={camera}
              defaultSettings={{
                centerCoordinate: [
                  discoveryLongitude ?? 0,
                  discoveryLatitude ?? 0,
                ],
                zoomLevel: 11,
              }}
            />
            {restaurants
              .filter(
                (restaurant) =>
                  restaurant.latitude != null && restaurant.longitude != null,
              )
              .map((restaurant) => {
                const selected =
                  selectedMapPlace?.source === "FINDEAT" &&
                  selectedMapPlace.restaurant.id === restaurant.id;
                return (
                  <Mapbox.MarkerView
                    key={restaurant.id}
                    coordinate={[restaurant.longitude!, restaurant.latitude!]}
                    anchor={{ x: 0.5, y: 0.5 }}
                    allowOverlap
                    allowOverlapWithPuck
                    isSelected={selected}
                  >
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() =>
                        selectMapPlace({ source: "FINDEAT", restaurant })
                      }
                      style={{
                        width: selected ? 52 : 48,
                        height: selected ? 52 : 48,
                        borderRadius: selected ? 26 : 24,
                        borderWidth: selected ? 4 : 3,
                        borderColor: selected ? "#111827" : "#6B7280",
                        backgroundColor: isDark ? "#111827" : "#FAF9F6",
                        padding: 3,
                        shadowColor: "#0B0B0A",
                        shadowOpacity: 0.22,
                        shadowRadius: 4,
                        shadowOffset: { width: 0, height: 2 },
                        elevation: 5,
                      }}
                    >
                      <Avatar
                        uri={restaurant.logoUrl}
                        username={restaurant.name}
                        fallbackType="restaurant"
                        size={selected ? 38 : 36}
                      />
                    </TouchableOpacity>
                  </Mapbox.MarkerView>
                );
              })}
            {placeQuery.trim().length >= 2
              ? placeSearchResults.map((item) => {
                  const restaurant =
                    item.source === "FINDEAT" ? item.restaurant : item;
                  const latitude = restaurant.latitude;
                  const longitude = restaurant.longitude;
                  if (latitude == null || longitude == null) return null;
                  return (
                    <Mapbox.MarkerView
                      key={`search-${searchResultKey(item)}`}
                      coordinate={[longitude, latitude]}
                      anchor={{ x: 0.5, y: 0.5 }}
                      allowOverlap
                      allowOverlapWithPuck
                      isSelected={selectedMapPlaceKey === searchResultKey(item)}
                    >
                      <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={() => selectMapPlace(item)}
                        className="h-12 w-12 items-center justify-center rounded-full border-[3px] border-gray-500 bg-white p-[3px] shadow-lg dark:bg-gray-900"
                      >
                        <Avatar
                          uri={
                            item.source === "FINDEAT"
                              ? item.restaurant.logoUrl
                              : null
                          }
                          username={restaurant.name}
                          fallbackType="restaurant"
                          size={36}
                        />
                      </TouchableOpacity>
                    </Mapbox.MarkerView>
                  );
                })
              : null}
            {list?.stayLocation ? (
              <Mapbox.PointAnnotation
                id="trip-stay"
                coordinate={[list.stayLocation.longitude, list.stayLocation.latitude]}
                onSelected={() => {
                  setSelectedMapPlace(null);
                  setStayInfoOpen(true);
                }}
              >
                <View
                  className="h-14 w-14 items-center justify-center rounded-full bg-white dark:bg-gray-900"
                  style={{
                    shadowColor: "#171717",
                    shadowOffset: { width: 0, height: 4 },
                    shadowOpacity: 0.24,
                    shadowRadius: 7,
                    elevation: 7,
                  }}
                >
                  <View className="h-11 w-11 items-center justify-center rounded-full border-2 border-amber-200 bg-amber-500 dark:border-amber-300">
                    <BedIcon size={22} color="#171717" weight="fill" />
                  </View>
                </View>
              </Mapbox.PointAnnotation>
            ) : null}
            <Mapbox.UserLocation visible />
          </Mapbox.MapView>
          {placeQuery.trim().length < 2 ? (
            <TouchableOpacity
              onPress={() => void returnToMyLocation()}
              className="absolute right-3 top-3 h-12 w-12 items-center justify-center rounded-full bg-white shadow-lg dark:bg-gray-800"
            >
              <CrosshairIcon
                size={22}
                color={isDark ? "#FAF9F6" : "#171717"}
                weight="fill"
              />
            </TouchableOpacity>
          ) : null}
          {placeQuery.trim().length >= 2 ? (
            <View
              className="absolute left-3 right-3 top-3 max-h-80 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-900"
            >
              <FlatList
                data={placeSearchResults}
                keyExtractor={searchResultKey}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) => renderPlaceSearchResult(item)}
                ListEmptyComponent={
                  searchingPlaces ? (
                    <ActivityIndicator className="my-8" color="#D97706" />
                  ) : (
                    <Text className="px-5 py-8 text-center text-gray-500">
                      {t("noResultsFound")}
                    </Text>
                  )
                }
              />
            </View>
          ) : null}
        </View>
      ) : placeQuery.trim().length >= 2 ? (
        <FlatList
          data={placeSearchResults}
          keyExtractor={searchResultKey}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 36 }}
          renderItem={({ item }) => renderPlaceSearchResult(item)}
          ListEmptyComponent={
            searchingPlaces ? (
              <ActivityIndicator className="mt-10" color="#D97706" />
            ) : (
              <View className="flex-1 items-center justify-center px-8 py-16">
                <View className="h-16 w-16 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-950/50">
                  <StorefrontIcon size={30} color="#D97706" weight="duotone" />
                </View>
                <Text className="mt-4 text-center text-lg font-bold text-black dark:text-white">
                  {t("noResultsFound")}
                </Text>
              </View>
            )
          }
        />
      ) : (
        <FlatList
          data={restaurants}
          keyExtractor={(restaurant) => restaurant.id}
          contentContainerStyle={{
            flexGrow: 1,
            paddingTop: 14,
            paddingBottom: 36,
          }}
          renderItem={({ item }) => (
            <MapRestaurantListCard
              restaurant={item}
              onOpen={() => router.push({ pathname: "/restaurants/[id]", params: { id: item.id } })}
              onShowOnMap={() => setMode("MAP")}
              onAdd={() => void addToTrip(item.id)}
              added={savedIds.has(item.id)}
            />
          )}
          ListEmptyComponent={
            <View className="flex-1 items-center justify-center px-8 py-16">
              <View className="h-16 w-16 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-950/50">
                <StorefrontIcon size={30} color="#D97706" weight="duotone" />
              </View>
              <Text className="mt-4 text-center text-lg font-bold text-black dark:text-white">
                {t("noResultsFound")}
              </Text>
              <Text className="mt-2 text-center leading-5 text-gray-500 dark:text-gray-400">
                {t("noPlacesToAddHint")}
              </Text>
            </View>
          }
        />
      )}

      <AppBottomSheet
        open={Boolean(selectedMapPlace && selectedPreview)}
        onClose={() => setSelectedMapPlace(null)}
        snapPoints={[selectedPreviewRestaurant ? "58%" : "42%"]}
      >
        <BottomSheetView className="flex-1 px-5 pb-7 pt-1">
          {selectedMapPlace && selectedPreview ? (
            <>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t("close")}
                onPress={() => setSelectedMapPlace(null)}
                className="absolute right-4 top-1 z-10 rounded-full bg-gray-100 p-2 dark:bg-gray-800"
              >
                <XIcon size={18} color="#6B7280" weight="bold" />
              </TouchableOpacity>

              <View className="flex-row items-center pt-2">
                <Avatar
                  uri={selectedPreviewRestaurant?.logoUrl}
                  username={selectedPreview.name}
                  size={56}
                  fallbackType="restaurant"
                />
                <View className="ml-4 min-w-0 flex-1 pr-8">
                  <View className="flex-row items-center">
                    <Text
                      numberOfLines={1}
                      className="min-w-0 flex-shrink text-lg font-bold text-black dark:text-white"
                    >
                      {selectedPreview.name}
                    </Text>
                    {selectedPreviewRestaurant ? (
                      <RestaurantBadge status={selectedPreviewRestaurant.status} />
                    ) : null}
                  </View>
                  {selectedPreview.address || selectedPreview.city ? (
                    <Text numberOfLines={2} className="mt-2 text-gray-500">
                      {[selectedPreview.address, selectedPreview.city]
                        .filter(Boolean)
                        .join(", ")}
                    </Text>
                  ) : null}
                  {selectedMapPlace.source === "GOOGLE" ? (
                    <Text className="mt-1 text-xs font-bold text-amber-600 dark:text-amber-300">
                      New to Rpik
                    </Text>
                  ) : null}
                </View>
              </View>

              {selectedPreviewRestaurant?.bio ? (
                <Text
                  numberOfLines={3}
                  className="mt-4 leading-5 text-gray-600 dark:text-gray-300"
                >
                  {selectedPreviewRestaurant.bio}
                </Text>
              ) : null}

              {selectedPreviewRestaurant ? (
                <RestaurantStats
                  averageRating={selectedAverageRating}
                  reviewsCount={
                    selectedPreviewRestaurant.reviewsCount ??
                    selectedReviews.length
                  }
                  followersCount={selectedPreviewRestaurant.followersCount ?? 0}
                />
              ) : null}

              <View className="mt-5 flex-row gap-3">
                {selectedPreviewRestaurant ? (
                  <TouchableOpacity
                    className="h-12 flex-1 items-center justify-center rounded-2xl bg-gray-100 dark:bg-gray-800"
                    onPress={() => {
                      const restaurantId = selectedPreviewRestaurant.id;
                      setSelectedMapPlace(null);
                      router.push({
                        pathname: "/restaurants/[id]",
                        params: { id: restaurantId },
                      });
                    }}
                  >
                    <Text className="font-bold text-black dark:text-white">
                      {t("map:viewRestaurant")}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  disabled={
                    selectedMapPlaceAdded ||
                    addingPlaceKey === selectedMapPlaceKey
                  }
                  onPress={() => void addSearchResult(selectedMapPlace)}
                  className={`h-12 flex-1 flex-row items-center justify-center rounded-2xl ${
                    selectedMapPlaceAdded
                      ? "bg-green-100 dark:bg-green-950"
                      : "bg-brand"
                  }`}
                >
                  {addingPlaceKey === selectedMapPlaceKey ? (
                    <ActivityIndicator size="small" color="#FAF9F6" />
                  ) : selectedMapPlaceAdded ? (
                    <CheckIcon size={18} color="#16A34A" weight="bold" />
                  ) : (
                    <PlusIcon size={18} color="#FAF9F6" weight="bold" />
                  )}
                  {addingPlaceKey !== selectedMapPlaceKey ? (
                    <Text
                      className={`ml-2 font-bold ${
                        selectedMapPlaceAdded
                          ? "text-green-700 dark:text-green-300"
                          : "text-white"
                      }`}
                    >
                      {selectedMapPlaceAdded ? t("inList") : t("addToList")}
                    </Text>
                  ) : null}
                </TouchableOpacity>
              </View>
            </>
          ) : null}
        </BottomSheetView>
      </AppBottomSheet>

      <AppBottomSheet
        open={stayInfoOpen && Boolean(list?.stayLocation)}
        onClose={() => setStayInfoOpen(false)}
        snapPoints={[list?.eventAt || list?.eventLocation ? "52%" : "38%"]}
      >
        <BottomSheetView className="flex-1 px-5 pb-7 pt-1">
          {list?.stayLocation ? (
            <>
              <View className="items-center">
                <View className="h-16 w-16 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-950">
                  <View className="h-12 w-12 items-center justify-center rounded-full bg-amber-500">
                    <BedIcon size={25} color="#171717" weight="fill" />
                  </View>
                </View>
                <Text className="mt-3 text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                  Your stay
                </Text>
                <Text numberOfLines={2} className="mt-1 text-center text-xl font-bold text-black dark:text-white">
                  {list.stayLocation.name}
                </Text>
                <Text className="mt-2 px-5 text-center text-sm leading-5 text-gray-500 dark:text-gray-400">
                  This location is used for nearby restaurant suggestions and trip distances.
                </Text>
              </View>

              {list.eventAt || list.eventLocation ? (
                <View className="mt-5 overflow-hidden rounded-2xl border border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-900">
                  {list.eventAt ? (
                    <View className="flex-row items-center px-4 py-3.5">
                      <View className="h-9 w-9 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-950">
                        <CalendarBlankIcon size={18} color="#D97706" weight="fill" />
                      </View>
                      <View className="ml-3 min-w-0 flex-1">
                        <Text className="text-xs font-bold text-gray-500 dark:text-gray-400">
                          Stay dates
                        </Text>
                        <Text numberOfLines={1} className="mt-0.5 font-bold text-black dark:text-white">
                          {new Intl.DateTimeFormat(undefined, {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          }).format(new Date(list.eventAt))}
                          {list.eventEndAt
                            ? ` – ${new Intl.DateTimeFormat(undefined, {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              }).format(new Date(list.eventEndAt))}`
                            : ""}
                        </Text>
                      </View>
                    </View>
                  ) : null}
                  {list.eventLocation ? (
                    <View className={`flex-row items-center px-4 py-3.5 ${list.eventAt ? "border-t border-gray-200 dark:border-gray-800" : ""}`}>
                      <View className="h-9 w-9 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-950">
                        <MapPinIcon size={18} color="#D97706" weight="fill" />
                      </View>
                      <View className="ml-3 min-w-0 flex-1">
                        <Text className="text-xs font-bold text-gray-500 dark:text-gray-400">
                          Trip destination
                        </Text>
                        <Text numberOfLines={1} className="mt-0.5 font-bold text-black dark:text-white">
                          {list.eventLocation}
                        </Text>
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : null}

              <View className="mt-5 flex-row gap-3">
                <TouchableOpacity
                  onPress={() => {
                    setStayInfoOpen(false);
                    camera.current?.setCamera({
                      centerCoordinate: [
                        list.stayLocation!.longitude,
                        list.stayLocation!.latitude,
                      ],
                      zoomLevel: 15,
                      animationDuration: 500,
                    });
                  }}
                  className="h-12 flex-1 flex-row items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-950"
                >
                  <NavigationArrowIcon size={18} color="#D97706" weight="fill" />
                  <Text className="ml-2 font-bold text-amber-700 dark:text-amber-300">
                    Show on map
                  </Text>
                </TouchableOpacity>
                {list.canEdit ? (
                  <TouchableOpacity
                    onPress={() => {
                      setStayInfoOpen(false);
                      router.push({
                        pathname: "/saved-lists/edit/[id]",
                        params: { id: list.id },
                      });
                    }}
                    className="h-12 flex-1 flex-row items-center justify-center rounded-2xl bg-gray-100 dark:bg-gray-800"
                  >
                    <PencilSimpleIcon size={18} color={isDark ? "#FAF9F6" : "#171717"} weight="bold" />
                    <Text className="ml-2 font-bold text-black dark:text-white">
                      Change stay
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </>
          ) : null}
        </BottomSheetView>
      </AppBottomSheet>

      <PostOptionsBottomSheet postId={optionsPostId} onClose={() => setOptionsPostId(null)} onDelete={deletePost} />
      <SharePostBottomSheet postId={sharePostId} onClose={() => setSharePostId(null)} onShared={(postId) => updateCount(postId, "sharesCount")} />
      <CommentsBottomSheet postId={selectedPostId} onClose={() => setSelectedPostId(null)} onCommentAdded={(postId) => updateCount(postId, "commentsCount")} />
    </SafeAreaView>
  );
}
