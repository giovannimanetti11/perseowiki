window.addEventListener('load', function() {
    if (typeof ol === 'undefined') {
        console.error('OpenLayers is not loaded.');
        return;
    }

    let map;
    const scientificNameElement = document.getElementById("scientificName");
    const scientificName = scientificNameElement.getAttribute("data-scientific-name");
    const recordCount = document.getElementById('record-count');
    const loading = document.getElementById('loading');
    const vectorSource = new ol.source.Vector();
    const clusterSource = new ol.source.Cluster({
        distance: 40,
        minDistance: 20,
        source: vectorSource
    });

    // Color function for clusters
    const getColor = (size) => {
        if (size > 1000) return '#800026';
        if (size > 500) return '#BD0026';
        if (size > 200) return '#E31A1C';
        if (size > 100) return '#FC4E2A';
        if (size > 50) return '#FD8D3C';
        if (size > 20) return '#FEB24C';
        return '#FED976';
    }

    // Radius function for clusters
    const getRadius = (size) => {
        if (size > 1000) return 20;
        if (size > 500) return 18;
        if (size > 200) return 16;
        if (size > 100) return 14;
        if (size > 50) return 12;
        if (size > 20) return 10;
        return 8;
    }

    // Style function for clusters
    const styleCache = {};
    const clusterStyleFunction = function(feature) {
        const size = feature.get('features').length;
        let style = styleCache[size];
        if (!style) {
            style = new ol.style.Style({
                image: new ol.style.Circle({
                    radius: getRadius(size),
                    stroke: new ol.style.Stroke({
                        color: 'rgba(255, 255, 255, 0.8)',
                        width: 2
                    }),
                    fill: new ol.style.Fill({
                        color: getColor(size)
                    })
                }),
                text: new ol.style.Text({
                    text: size.toString(),
                    fill: new ol.style.Fill({
                        color: '#fff'
                    }),
                    stroke: new ol.style.Stroke({
                        color: 'rgba(0, 0, 0, 0.6)',
                        width: 3
                    }),
                    font: 'bold 12px Arial'
                })
            });
            styleCache[size] = style;
        }
        return style;
    };

    // Fetch with timeout function
    const fetchWithTimeout = (url, options, timeout = 10000) => {
        return new Promise((resolve, reject) => {
            const controller = new AbortController();
            const id = setTimeout(() => {
                controller.abort();
                reject(new Error('Request timed out'));
            }, timeout);

            fetch(url, { ...options, signal: controller.signal })
                .then(response => {
                    clearTimeout(id);
                    resolve(response);
                })
                .catch(error => {
                    clearTimeout(id);
                    reject(error);
                });
        });
    };

    // Get taxon key function
    const getTaxonKey = (scientificName) => {
        return fetchWithTimeout(`https://api.gbif.org/v1/species/match?name=${encodeURIComponent(scientificName)}`, {cache: "no-store"})
            .then(response => response.json())
            .then(data => data.usageKey)
            .catch(error => {
                console.error('Error fetching taxon key:', error);
                return null;
            });
    };
    
    // Get occurrences function
    const getOccurrences = (taxonKey, basisOfRecord, offset) => {
        let url = `https://api.gbif.org/v1/occurrence/search?taxon_key=${taxonKey}&limit=300&offset=${offset}&basisOfRecord=${basisOfRecord}&year=2023&hasCoordinate=true`;
        return fetchWithTimeout(url, {cache: "no-store"})
            .then(response => response.json())
            .catch(error => {
                console.error('Error fetching occurrences:', error);
                return null;
            });
    };

    // Render occurrences function
    const renderOccurrences = (occurrences, basisOfRecord) => {
        occurrences.forEach(function (occurrence) {
            if (occurrence.decimalLatitude && occurrence.decimalLongitude) {
                const marker = new ol.Feature({
                    geometry: new ol.geom.Point(ol.proj.fromLonLat([occurrence.decimalLongitude, occurrence.decimalLatitude])),
                    title: occurrence.species,
                    count: 1,
                    record: basisOfRecord,
                    date: occurrence.eventDate
                });
                vectorSource.addFeature(marker);
            }
        });
    };

    // Fetch records function
    const fetchRecords = (taxonKey, basisOfRecord) => {
        const limit = 300;
        let isFirstBatch = true;
        let totalRecords = 0;

        const loadRecords = (offset) => {
            getOccurrences(taxonKey, basisOfRecord, offset)
                .then(response => {
                    if (response && response.results) {
                        const records = response.results;
                        renderOccurrences(records, basisOfRecord);
                        totalRecords += records.length;

                        if (isFirstBatch) {
                            initMap();
                            map.updateSize();
                            isFirstBatch = false;
                        }

                        // Update the record count
                        if (recordCount) {
                            recordCount.textContent = totalRecords;
                        }

                        // Update map every 5 batches or on last batch
                        if (offset % (limit * 5) === 0 || response.endOfRecords) {
                            updateMap();
                        }

                        // If there are more records, continue loading
                        if (response.endOfRecords === false) {
                            setTimeout(() => loadRecords(offset + limit), 0);
                        } else {
                            console.log('Finished loading all records. Total:', totalRecords);
                            loading.style.display = "none";
                        }
                    } else {
                        console.error('Invalid response from getOccurrences');
                        loading.style.display = "none";
                    }
                })
                .catch(error => {
                    console.error('Error loading records:', error);
                    // Retry after a short delay
                    setTimeout(() => loadRecords(offset), 1000);
                });
        };

        loadRecords(0);
    };

    // Initialize map function
    const initMap = () => {
        if (!map) { 
            map = new ol.Map({
                layers: [
                    new ol.layer.Tile({
                        source: new ol.source.OSM()
                    }),
                    new ol.layer.Vector({
                        source: clusterSource,
                        style: clusterStyleFunction
                    })
                ],
                target: 'map',
                view: new ol.View({
                    center: [0, 0],
                    zoom: 2
                }),
                controls: [
                    new ol.control.Zoom(),
                    new ol.control.FullScreen(),
                    new ol.control.ScaleLine()
                ]
            });
        }
    };

    // Update map function
    const updateMap = () => {
        if (map) {
            map.getView().fit(vectorSource.getExtent(), {
                padding: [50, 50, 50, 50],
                duration: 1000
            });
        }
    };

    // Render map function
    const renderMap = () => {
        loading.style.display = "block";
        getTaxonKey(scientificName)
            .then(taxonKey => {
                if (taxonKey) {
                    const basisOfRecord = 'HUMAN_OBSERVATION';
                    document.getElementById('plant-name').textContent = scientificName;
                    fetchRecords(taxonKey, basisOfRecord);
                } else {
                    console.error('Unable to get taxon key');
                    loading.style.display = "none";
                }
            })
            .catch(error => {
                console.error('Error rendering map:', error);
                loading.style.display = "none";
            });
    };

    renderMap();
});