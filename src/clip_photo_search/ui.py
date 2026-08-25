from __future__ import annotations

from pathlib import Path

import streamlit as st

from clip_photo_search.config import Settings
from clip_photo_search.models import SearchFilters
from clip_photo_search.service import PhotoSearchService, create_service
from clip_photo_search.store import VectorStore


st.set_page_config(page_title="CLIP Photo Search", page_icon="🔎", layout="wide")


@st.cache_resource(show_spinner="Loading the image-search model…")
def _service(settings: Settings) -> PhotoSearchService:
    return create_service(settings)


settings = Settings.from_env()
store = VectorStore(settings.database_path)
library = store.stats()

st.title("CLIP Photo Search")
st.caption("Search a local photo folder with plain English. Images stay on this computer.")

with st.sidebar:
    st.subheader("Library")
    st.metric("Indexed photos", f"{library.photo_count:,}")
    st.caption(f"Model: `{settings.model_id}`")
    folder_text = st.text_input("Photo folder", placeholder="/Users/you/Pictures")
    index_clicked = st.button("Index or refresh", type="primary", use_container_width=True)

if index_clicked:
    folder = Path(folder_text).expanduser() if folder_text.strip() else None
    if not folder or not folder.is_dir():
        st.error("Enter an existing photo folder.")
    else:
        progress_bar = st.progress(0.0, text="Finding photos…")

        def update_progress(processed: int, total: int, path: Path, failures: int) -> None:
            amount = processed / total if total else 1.0
            progress_bar.progress(amount, text=f"{processed:,}/{total:,}: {path.name}")

        try:
            result = _service(settings).index_folder(folder, update_progress)
            progress_bar.progress(1.0, text="Index is up to date")
            st.success(
                f"Added {result.added:,}, updated {result.updated:,}, "
                f"unchanged {result.unchanged:,}, removed {result.removed:,}."
            )
            library = store.stats()
            if result.errors:
                with st.expander(f"{result.failed} photo(s) could not be indexed"):
                    for error in result.errors:
                        st.code(error)
        except Exception as error:
            st.exception(error)

index_ready = library.photo_count > 0 and library.model_id == settings.model_id

with st.form("search"):
    query = st.text_input(
        "Describe what you want to find",
        placeholder="dog on a beach",
        disabled=not index_ready,
    )
    result_count = st.slider("Number of results", 4, 40, 20, 4)
    with st.expander("Filters"):
        filter_columns = st.columns(3)
        after = filter_columns[0].text_input("Captured after", placeholder="2025-01-01")
        before = filter_columns[1].text_input("Captured before", placeholder="2026-01-01")
        screenshots_only = filter_columns[2].checkbox("Screenshots only")
    search_clicked = st.form_submit_button(
        "Search", type="primary", disabled=not index_ready
    )

if library.photo_count == 0:
    st.info("Choose a folder in the sidebar and build the first index.")
elif not index_ready:
    st.warning("The configured model changed. Refresh the folder to rebuild compatible embeddings.")
elif search_clicked and query.strip():
    try:
        with st.spinner("Searching…"):
            results = _service(settings).search(
                query,
                result_count,
                SearchFilters(
                    captured_after=after or None,
                    captured_before=before or None,
                    screenshot_only=screenshots_only,
                ),
            )
        if not results:
            st.warning("No matching photos were found.")
        else:
            columns = st.columns(4)
            for index, result in enumerate(results):
                with columns[index % 4]:
                    if result.source_path.exists():
                        details = [f"{result.score:.3f}", result.source_path.name]
                        if result.captured_at:
                            details.append(result.captured_at[:10])
                        st.image(
                            str(result.source_path),
                            caption=" · ".join(details),
                            use_container_width=True,
                        )
                    else:
                        st.warning(f"Missing: {result.source_path.name}")
    except Exception as error:
        st.exception(error)
